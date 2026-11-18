import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { mock } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { hash } from "bcryptjs";
import { S3Client } from "@aws-sdk/client-s3";

const databaseUrl = new URL(process.env.DATABASE_URL);
assert.match(databaseUrl.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
assert(["localhost", "127.0.0.1"].includes(databaseUrl.hostname));
const parent = await fs.realpath(os.tmpdir());
const root = await fs.mkdtemp(path.join(parent, "hospital-backup-admin-"));
const drive = path.join(root, "drive");
await fs.mkdir(drive);
process.env.EOPD_HOSPITAL_BACKUP_CONFIG = path.join(root, "backup.env");
await fs.writeFile(process.env.EOPD_HOSPITAL_BACKUP_CONFIG, [
  "BACKUP_LOCAL_DIRECTORY=" + drive,
  "BACKUP_ENCRYPTION_KEY=" + randomBytes(32).toString("base64url"),
  "B2_BUCKET=fixture-admin-backups",
  "B2_REGION=us-east-005",
  "B2_ENDPOINT=https://s3.us-east-005.backblazeb2.com",
  "B2_PREFIX=hospital/",
  "B2_KEY_ID=fixture-uploader",
  "B2_APPLICATION_KEY=fixture-secret",
].join("\n"), { flag: "wx", mode: 0o600 });

const objects = new Map();
let releaseUpload;
const uploadGate = new Promise(resolve => { releaseUpload = resolve; });
let failUpload = true;
let locked = true;
const storage = mock.method(S3Client.prototype, "send", async command => {
  const key = command.input.Key;
  if (command.constructor.name === "GetObjectCommand") {
    const bytes = objects.get(key);
    if (!bytes) throw Object.assign(new Error("Missing fixture object"), { name: "NoSuchKey" });
    return { Body: Readable.from([bytes]), ContentLength: bytes.length };
  }
  assert.equal(command.constructor.name, "PutObjectCommand");
  await uploadGate;
  if (failUpload && key.endsWith("/manifest.enc")) {
    failUpload = false;
    throw new Error("Simulated B2 outage");
  }
  objects.set(key, Buffer.concat(await Array.fromAsync(command.input.Body)));
  return {};
});
const originalFetch = globalThis.fetch;
const native = mock.method(globalThis, "fetch", async (url, options) => {
  if (!String(url).includes(".backblazeb2.com")) return originalFetch(url, options);
  const method = new URL(url).pathname.split("/").at(-1);
  if (method === "b2_authorize_account") return Response.json({
    authorizationToken: "fixture-token", accountId: "fixture-account",
    apiInfo: { storageApi: {
      apiUrl: "https://api005.backblazeb2.com", s3ApiUrl: "https://s3.us-east-005.backblazeb2.com",
      allowed: {
        buckets: [{ id: "fixture-bucket", name: "fixture-admin-backups" }], namePrefix: "hospital/",
        capabilities: ["listBuckets", "listFiles", "readFiles", "writeFiles",
          "readBucketRetentions", "readFileRetentions", "readFileLegalHolds"],
      },
    } },
  });
  if (method === "b2_list_buckets") return Response.json({ buckets: [{ bucketType: "allPrivate" }] });
  assert.equal(method, "b2_list_file_versions");
  const input = JSON.parse(options.body);
  return Response.json({ files: [...objects].filter(([key]) => key.startsWith(input.prefix)).map(([key, bytes], index) => ({
    fileName: key, fileId: "fixture-" + index, action: "upload", contentLength: bytes.length,
    fileRetention: { isClientAuthorizedToRead: locked, value: locked ? { mode: "compliance", retainUntilTimestamp: Date.now() + 8 * 86400000 } : null },
    legalHold: { isClientAuthorizedToRead: locked, value: null },
  })) });
});
const { app } = await import("../../src/app.js");
const { prisma } = await import("../../src/config/prisma.js");
const { env } = await import("../../src/config/env.js");
const { ensureSystemRoles } = await import("../../src/services/roleService.js");
let server;
let token;
let origin;
async function request(endpoint, selectedToken = token, method = "GET", body) {
  const response = await fetch(origin + endpoint, {
    method, headers: { "Content-Type": "application/json", ...(selectedToken ? { Authorization: "Bearer " + selectedToken } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, data: await response.json() };
}
async function waitForCompletion() {
  for (let attempt = 0; attempt < 600; attempt++) {
    const result = await request("/admin/backups/hospital");
    assert.equal(result.status, 200);
    if (!result.data.operation) return result.data;
    await delay(100);
  }
  throw new Error("The background backup operation did not finish.");
}

try {
  await ensureSystemRoles();
  const password = "HospitalBackupFixture123!";
  const passwordHash = await hash(password, 4);
  const users = {};
  for (const role of ["ADMIN", "PATIENT"]) {
    users[role] = await prisma.user.create({ data: {
      email: "hospital-" + role.toLowerCase() + "@eopd.test", passwordHash,
      role: { connect: { code: role } }, termsAcceptedAt: new Date(), termsVersion: "1.0",
    } });
  }
  await prisma.backupRecord.create({ data: {
    fileName: "legacy-only.enc", storagePath: "fixture/legacy-only.enc", createdById: users.ADMIN.id, status: "FAILED",
  } });
  server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  origin = "http://127.0.0.1:" + server.address().port + "/api";
  const login = async role => {
    const response = await request("/auth/login", null, "POST", { email: users[role].email, password });
    assert.equal(response.status, 200);
    return response.data.accessToken;
  };
  token = await login("ADMIN");
  const patientToken = await login("PATIENT");
  assert.equal((await request("/admin/backups/hospital", null)).status, 401);
  assert.equal((await request("/admin/backups/hospital", patientToken)).status, 403);
  assert.equal((await request("/admin/backups/hospital", patientToken, "POST")).status, 403);

  const create = await request("/admin/backups/hospital", token, "POST");
  assert.equal(create.status, 202);
  assert.equal((await request("/admin/backups/hospital", token, "POST")).status, 409);
  releaseUpload();
  let state = await waitForCompletion();
  const snapshotId = create.data.operation.snapshotId;
  let snapshot = state.snapshots.find(row => row.snapshotId === snapshotId);
  assert(snapshot.localVerifiedAt && snapshot.localAvailable);
  assert.equal(state.localAvailabilityChecked, true);
  assert.equal(state.managedByHospitalWorker, false);
  assert.equal(snapshot.offsiteVerifiedAt, null);
  assert(snapshot.canRetry && snapshot.failures.length);
  assert.equal(snapshot.retryAt, null);
  assert.equal(await prisma.notification.count({ where: {
    userId: users.ADMIN.id, channel: "IN_APP", title: "Hospital backup needs attention",
  } }), 1);
  const attempt = await request("/admin/backups/hospital/" + snapshotId + "/retry", token, "POST");
  assert.equal(attempt.status, 202);
  state = await waitForCompletion();
  snapshot = state.snapshots.find(row => row.snapshotId === snapshotId);
  assert(snapshot.completedAt && snapshot.localVerifiedAt && snapshot.offsiteVerifiedAt);
  assert.equal(snapshot.attemptCount, 2);
  assert.equal(snapshot.canRetry, false);
  assert.equal(snapshot.snapshotId, snapshotId);
  assert(!JSON.stringify(state).includes("fixture-secret"));
  assert(!JSON.stringify(state).includes(root));

  const lockUrl = "/admin/backups/hospital/" + snapshotId + "/retention";
  locked = false;
  assert.equal((await request(lockUrl)).data.state, "UNKNOWN");
  locked = true;
  const protection = await request(lockUrl);
  assert.equal(protection.data.state, "LOCKED");
  assert(protection.data.lockedUntil);
  const testUrl = "/admin/backups/hospital/" + snapshotId + "/rehearse";
  assert.equal((await request(testUrl, token, "POST", { source: "local", destination: "/outside" })).status, 400);
  const test = await request(testUrl, token, "POST", { source: "local" });
  assert.equal(test.status, 202);
  state = await waitForCompletion();
  assert.equal(state.snapshots.find(row => row.snapshotId === snapshotId).latestTest.successful, true);
  assert.equal(state.rehearsals.length, 1);
  const databaseFile = path.join(drive, snapshotId, "database.enc");
  const original = await fs.readFile(databaseFile);
  const corrupted = Buffer.from(original);
  corrupted[corrupted.length - 1] ^= 1;
  await fs.writeFile(databaseFile, corrupted);
  assert.equal((await request(testUrl, token, "POST", { source: "local" })).status, 202);
  state = await waitForCompletion();
  await fs.writeFile(databaseFile, original);
  assert.equal(state.rehearsals.length, 2);
  const failedTest = state.snapshots.find(row => row.snapshotId === snapshotId).latestTest;
  assert.equal(failedTest.successful, false);
  assert.deepEqual(failedTest.errors, ["BACKUP_VERIFICATION"]);
  await fs.writeFile(path.join(root, "rehearsals", randomUUID() + ".json"), "interrupted report");
  state = (await request("/admin/backups/hospital")).data;
  assert.equal(state.rehearsals.length, 2);
  assert(state.issues.includes("Some restore-test reports could not be read."));
  assert.equal((await request("/admin/backups")).data.backups.length, 1);
  const audit = await prisma.auditTrail.findMany({ where: {
    action: "HOSPITAL_BACKUP_OPERATION_COMPLETED", entityId: snapshotId, actorUserId: users.ADMIN.id,
  } });
  assert.equal(audit.length, 4);
  assert(audit.some(event => event.outcome === "FAILED"));
  assert(audit.some(event => event.outcome === "SUCCESS"));
  await prisma.hospitalBackupRun.createMany({ data: Array.from({ length: 30 }, (_value, index) => {
    const scheduledAt = new Date(Date.UTC(2025, 0, index + 1));
    return { scheduledAt, snapshotId: scheduledAt.toISOString().replace(/[:.]/g, "-") + "-" + randomUUID() };
  }) });
  const firstPage = (await request("/admin/backups/hospital?page=1")).data;
  const secondPage = (await request("/admin/backups/hospital?page=2")).data;
  assert.equal(firstPage.pagination.total, 31);
  assert.equal(firstPage.pagination.pageSize, 5);
  assert.equal(firstPage.pagination.totalPages, 7);
  assert.equal(firstPage.snapshots.length, 5);
  assert.equal(secondPage.snapshots.length, 5);
  assert(!secondPage.snapshots.some(row => firstPage.snapshots.some(other => other.snapshotId === row.snapshotId)));
  const allSnapshots = [...firstPage.snapshots, ...secondPage.snapshots];
  for (let page = 3; page <= firstPage.pagination.totalPages; page++) {
    const result = (await request("/admin/backups/hospital?page=" + page)).data;
    assert.equal(result.snapshots.length, page === 7 ? 1 : 5);
    allSnapshots.push(...result.snapshots);
  }
  assert.equal(new Set(allSnapshots.map(row => row.snapshotId)).size, 31);
  assert.equal((await request("/admin/backups/hospital?page=99")).data.pagination.page, 7);
  const olderId = secondPage.snapshots[0].snapshotId;
  assert.equal((await request("/admin/backups/hospital/" + olderId + "/rehearse", token, "POST", { source: "local" })).status, 409);
  assert.equal((await request("/admin/backups/hospital?page=0")).status, 400);
  const originalConfig = env.EOPD_HOSPITAL_BACKUP_CONFIG;
  const originalDatabase = env.DATABASE_URL;
  try {
    env.EOPD_HOSPITAL_BACKUP_CONFIG = path.join(root, "not-configured.env");
    env.DATABASE_URL = "postgresql://fixture:fixture@db.fixture.supabase.co:5432/postgres";
    const hosted = (await request("/admin/backups/hospital")).data;
    assert.equal(hosted.configured, false);
    assert.equal(hosted.localAvailabilityChecked, false);
    assert.equal(hosted.managedByHospitalWorker, true);
    const recorded = hosted.snapshots.find(row => row.snapshotId === snapshotId);
    assert(recorded.localVerifiedAt, "The recorded verification must be retained.");
    assert.equal(recorded.localAvailable, false, "A remote drive must not be claimed accessible.");
    env.DATABASE_URL = originalDatabase;
    assert.equal((await request("/admin/backups/hospital")).data.managedByHospitalWorker, false);
  } finally {
    env.EOPD_HOSPITAL_BACKUP_CONFIG = originalConfig;
    env.DATABASE_URL = originalDatabase;
  }
  const permission = await prisma.permission.findUniqueOrThrow({ where: { code: "MANAGE_BACKUPS" } });
  await prisma.rolePermission.deleteMany({ where: { roleId: users.ADMIN.roleId, permissionId: permission.id } });
  assert.equal((await request("/admin/backups/hospital")).status, 403);
  assert.equal((await request("/admin/backups/hospital", token, "POST")).status, 403);
  console.log("Admin backup APIs passed five-row pagination without lost entries, remote-drive uncertainty, authorization, async creation, retry, restore tests, retention inspection and audit checks.");
} finally {
  releaseUpload();
  if (server) await new Promise(resolve => server.close(resolve));
  native.mock.restore();
  storage.mock.restore();
  await prisma.$disconnect();
  const absolute = await fs.realpath(root);
  assert.equal(path.dirname(absolute), parent);
  assert(path.basename(absolute).startsWith("hospital-backup-admin-"));
  await fs.rm(absolute, { recursive: true, force: true });
}
