import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { mock } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { hash } from "bcryptjs";
import { S3Client } from "@aws-sdk/client-s3";
import pg from "pg";
import sharp from "sharp";

const sourceUrl = new URL(process.env.DATABASE_URL);
assert(["localhost", "127.0.0.1"].includes(sourceUrl.hostname));
assert.match(sourceUrl.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
const parent = await fs.realpath(os.tmpdir());
const root = await fs.mkdtemp(path.join(parent, "hospital-production-restore-"));
const key = randomBytes(32).toString("base64url");
const drive = path.join(root, "drive");
await fs.mkdir(drive);
process.env.EOPD_HOSPITAL_BACKUP_CONFIG = path.join(root, "backup.env");
process.env.R2_ACCOUNT_ID = "b".repeat(32);
process.env.R2_ACCESS_KEY_ID = "fixture-restore-picture-access";
process.env.R2_SECRET_ACCESS_KEY = "fixture-restore-picture-secret";
process.env.R2_PROFILE_PICTURE_BUCKET = "fixture-production-restore-pictures";
process.env.PAYMONGO_SECRET_KEY = "sk_test_eopd_recovery_fixture";
process.env.PAYMONGO_PUBLIC_KEY = "pk_test_eopd_recovery_fixture";
await fs.writeFile(process.env.EOPD_HOSPITAL_BACKUP_CONFIG, [
  "BACKUP_LOCAL_DIRECTORY=" + drive, "BACKUP_ENCRYPTION_KEY=" + key,
  "B2_BUCKET=fixture-production-backups", "B2_REGION=us-east-005",
  "B2_ENDPOINT=https://s3.us-east-005.backblazeb2.com", "B2_PREFIX=hospital/",
  "B2_KEY_ID=fixture-recovery", "B2_APPLICATION_KEY=fixture-recovery-secret",
].join("\n"), { mode: 0o600 });
const objects = new Map();
const sourceFiles = [];
let failValidation = false;
const pictureReads = new Map();
const storage = mock.method(S3Client.prototype, "send", async command => {
  const id = command.input.Bucket + "/" + command.input.Key;
  if (command.constructor.name === "PutObjectCommand") {
    const bytes = Buffer.isBuffer(command.input.Body) ? command.input.Body : Buffer.concat(await Array.fromAsync(command.input.Body));
    objects.set(id, Buffer.from(bytes)); return {};
  }
  if (command.constructor.name === "GetObjectCommand") {
    const count = (pictureReads.get(id) ?? 0) + 1;
    pictureReads.set(id, count);
    // First GET validates staging; the second GET validates the live replacement.
    if (failValidation && command.input.Bucket === process.env.R2_PROFILE_PICTURE_BUCKET &&
        !id.includes("/original/") && count === 2) throw new Error("Simulated live storage verification failure");
    const bytes = objects.get(id);
    if (!bytes) throw Object.assign(new Error("Missing fixture object"), { name: "NoSuchKey" });
    return { Body: Readable.from([bytes]), ContentLength: bytes.length };
  }
  assert.equal(command.constructor.name, "DeleteObjectCommand");
  objects.delete(id); return {};
});
const originalFetch = globalThis.fetch;
let paidBillId;
let providerRequests = 0;
let releaseProvider;
let reachedProvider;
let providerGate;
const network = mock.method(globalThis, "fetch", async (input, options = {}) => {
  const target = String(input);
  if (!target.startsWith("https://api.paymongo.com/")) return originalFetch(input, options);
  assert.equal(options.method ?? "GET", "GET", "Recovery must never create or charge a checkout");
  providerRequests++;
  reachedProvider?.();
  await providerGate;
  if (target.includes("/payment_intents/")) throw new Error("Simulated unavailable provider status");
  return Response.json({ data: {
    id: "cs_recovery_fixture", type: "checkout_session", attributes: {
      status: "active", metadata: { payment_record_id: paidBillId },
      payments: [{ id: "pay_recovery_fixture", type: "payment", attributes: {
        status: "paid", amount: 20000, currency: "PHP", paid_at: Math.floor(Date.now() / 1000),
        source: { type: "gcash" },
      } }],
    },
  } });
});

const { app } = await import("../../src/app.js");
const { prisma } = await import("../../src/config/prisma.js");
const { ensureSystemRoles } = await import("../../src/services/roleService.js");
const { createHospitalBackup } = await import("../../src/services/hospitalBackupService.js");
const { restoreHospitalBackup, hospitalRestoreStatus, recoverInterruptedHospitalRestore } =
  await import("../../src/services/hospitalRestoreService.js");
const { readHospitalBackupConfig } = await import("../../src/services/hospitalBackupConfig.js");
const { readHospitalRestoreState, writeHospitalRestoreState, runPrivilegedRestore,
  runHospitalSystemTask, assertFreshRestoreAuthentication } = await import("../../src/services/hospitalRecoveryState.js");
const { tryHospitalBackupLock } = await import("../../src/services/hospitalBackupLock.js");
const { rehearseHospitalBackup } = await import("../../src/services/hospitalBackupRehearsal.js");
const { generatePayMongoPaymentQr } = await import("../../src/services/paymentService.js");
const { verifySecretaryPayment } = await import("../../src/services/staffOperationsService.js");
const { medicalRequestDocumentDirectory } = await import("../../src/services/documentStorageService.js");
const { storePriorityDocument } = await import("../../src/services/priorityDocumentStorageService.js");
const config = await readHospitalBackupConfig();
let server;
let origin;
let token;
const password = "HospitalRecoveryFixture123!";
const tag = randomUUID().slice(0, 8);
let adminUser;

async function request(endpoint, selectedToken = token, method = "GET", body) {
  const response = await fetch(origin + endpoint, { method,
    headers: { "Content-Type": "application/json", ...(selectedToken ? { Authorization: "Bearer " + selectedToken } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, data: await response.json() };
}
async function login() {
  const response = await request("/auth/login", null, "POST", { email: adminUser.email, password });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  token = response.data.accessToken;
}
async function execute(snapshotId, overrides = {}) {
  const lease = await tryHospitalBackupLock();
  assert(lease);
  try {
    return await restoreHospitalBackup({ snapshotId, source: "local", config,
      actor: { actorUserId: adminUser.id, actorRole: "ADMIN" }, lease, ...overrides });
  } finally { await lease.release(); }
}
async function finish(decision) {
  const state = await readHospitalRestoreState();
  const response = await request("/admin/backups/hospital/restore/decision", token, "POST", {
    restoreId: state.restoreId, decision, acknowledgeRecovery: true,
  });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  return response.data;
}
try {
  await ensureSystemRoles();
  const passwordHash = await hash(password, 4);
  async function user(role, profile = {}) {
    return prisma.user.create({ data: {
      email: "restore-" + role.toLowerCase() + "-" + tag + "@eopd.test", passwordHash,
      role: { connect: { code: role } }, termsAcceptedAt: new Date(), termsVersion: "test", ...profile,
    }, include: { patient: true, doctor: true } });
  }
  adminUser = await user("ADMIN");
  const doctor = await user("DOCTOR", { doctor: { create: {
    firstName: "Recovery", lastName: "Doctor", specialization: "Internal Medicine",
    contactNumber: "DOC-" + tag, licenseNumber: "PRC-" + tag,
  } } });
  const patient = await user("PATIENT", { patient: { create: {
    firstName: "Snapshot", lastName: "Patient", contactNumber: "PAT-" + tag,
    dateOfBirth: new Date("1990-01-01"), addressLine: "Synthetic fixture",
  } } });
  const secretary = await user("DOCTOR_SECRETARY", { doctorSecretary: { create: {
    assignedDoctorId: doctor.doctor.id, firstName: "Recovery", lastName: "Secretary",
    contactNumber: "SEC-" + tag, employeeNumber: "SEC-" + tag,
  } } });
  const disabledUser = await user("OPD_STAFF");
  const deletedUser = await user("OPD_STAFF", { email: "restore-deleted-" + tag + "@eopd.test" });
  await prisma.userMfaFactor.create({ data: {
    userId: doctor.id, secretEnvelope: "synthetic-old-envelope", confirmedAt: new Date(), version: 1, lastAcceptedStep: 100n,
  } });
  async function visit(startTime = "09:00") {
    return prisma.appointment.create({ data: {
      patientId: patient.patient.id, doctorId: doctor.doctor.id, appointmentDate: new Date(),
      startTime, endTime: "10:00", source: "ONLINE", bookedById: patient.id, status: "COMPLETED", completedAt: new Date(),
    } });
  }
  async function bill(appointment, extra = {}) {
    return prisma.paymentRecord.create({ data: {
      appointmentId: appointment.id, subtotal: 200, amountDue: 200, method: "CASH",
      isPosted: true, billRevision: 1, ...extra,
    } });
  }
  const appointment = await visit();
  const cash = await bill(appointment);
  const online = await bill(await visit("09:15"), {
    method: "ONLINE", paymentProvider: "PayMongo", paymongoCheckoutSessionId: "cs_recovery_fixture",
    paymongoCheckoutUrl: "https://checkout.paymongo.com/fixture", paymongoStatus: "active",
  });
  paidBillId = online.id;
  await prisma.paymentCheckoutSession.create({ data: {
    paymentId: online.id, expectedAmountCentavos: 20000, expectedCurrency: "PHP", billRevision: 1,
    gatewaySessionId: "cs_recovery_fixture", lifecycle: "CREATED",
  } });
  const changed = await bill(await visit("09:30"), { status: "PENDING_VERIFICATION", amountPaid: 100 });
  const unavailableProvider = await bill(await visit("10:00"), {
    method: "ONLINE", paymentProvider: "PayMongo QR Ph", paymongoPaymentIntentId: "pi_unavailable_fixture",
    paymongoQrGeneratedAt: new Date(), paymongoQrExpiresAt: new Date(Date.now() + 600000), paymongoStatus: "awaiting_next_action",
  });
  await prisma.patientFeedback.create({ data: {
    patientId: patient.patient.id, appointmentId: appointment.id, submittedById: patient.id, rating: 5,
  } });
  await fs.mkdir(medicalRequestDocumentDirectory, { recursive: true });
  for (const text of ["Current", "Retained"]) {
    const file = path.join(medicalRequestDocumentDirectory, randomUUID() + ".pdf");
    await fs.writeFile(file, "%PDF-1.7\nSynthetic " + text, { flag: "wx" });
    sourceFiles.push(file);
  }
  const priority = await storePriorityDocument({ buffer: Buffer.from("%PDF-1.7\nPriority"), size: 17,
    mimetype: "application/pdf", originalname: "proof.pdf" });
  sourceFiles.push(priority.documentStoragePath);
  await prisma.priorityRequest.create({ data: {
    patientId: patient.patient.id, appointmentId: appointment.id, category: "SENIOR_CITIZEN", ...priority,
  } });
  const document = await prisma.medicalRequest.create({ data: {
    patientId: patient.patient.id, doctorId: doctor.doctor.id, appointmentId: appointment.id,
    purpose: "Recovery fixture", requestType: "MEDICAL_CERTIFICATE", documentStoragePath: sourceFiles[0],
    documentFileSize: BigInt((await fs.stat(sourceFiles[0])).size),
  } });
  const certificate = await prisma.medicalCertificate.create({ data: {
    doctorId: doctor.doctor.id, patientId: patient.patient.id, appointmentId: appointment.id,
    requestId: document.id, purpose: "Recovery fixture", documentStoragePath: sourceFiles[0],
  } });
  await prisma.medicalCertificateVersion.create({ data: {
    certificateId: certificate.id, requestId: document.id, generatedByDoctorId: doctor.doctor.id,
    certificateNumber: "RECOVERY-" + tag, verificationTokenHash: "e".repeat(64), snapshot: {},
    documentStoragePath: sourceFiles[1],
  } });
  const pictureBytes = await sharp({ create: { width: 64, height: 64, channels: 3,
    background: { r: 30, g: 60, b: 90 } } }).webp().toBuffer();
  const picture = {
    bucket: process.env.R2_PROFILE_PICTURE_BUCKET,
    objectKey: "doctor-profile-pictures/" + doctor.doctor.id + "/" + randomUUID() + ".webp",
    contentType: "image/webp", size: pictureBytes.length, sha256: createHash("sha256").update(pictureBytes).digest("hex"),
  };
  const originalPictureId = picture.bucket + "/" + picture.objectKey;
  objects.set(originalPictureId, pictureBytes);
  await prisma.doctor.update({ where: { id: doctor.doctor.id }, data: { profilePicture: picture } });
  const sms = await prisma.notification.create({ data: {
    userId: patient.id, type: "GENERAL", channel: "SMS", status: "PENDING", title: "Synthetic SMS", message: "Synthetic message",
  } });
  const oldSessionId = randomUUID();
  await prisma.userAuthSession.create({ data: { id: oldSessionId, userId: patient.id, expiresAt: new Date(Date.now() + 86400000) } });
  await prisma.userMfaSession.create({ data: { userId: adminUser.id, clerkSessionId: "fixture-before-restore",
    factorVersion: 1, verifiedAt: new Date(), expiresAt: new Date(Date.now() + 86400000) } });
  await prisma.pwaOfflineDevice.create({ data: {
    deviceId: randomUUID(), actorUserId: doctor.id, sessionId: "fixture-before-restore", roleCode: "DOCTOR",
    scopeHash: "a".repeat(64), expiresAt: new Date(Date.now() + 86400000),
  } });
  server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  origin = "http://127.0.0.1:" + server.address().port + "/api";
  await login();
  const oldToken = token;
  // Exercise compatibility with the complete format created before backup-run tracking was added.
  const serverDirectory = fileURLToPath(new URL("../../", import.meta.url));
  const installedMigrations = (await fs.readdir(path.join(serverDirectory, "prisma/migrations"), { withFileTypes: true }))
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  const compatibilityClient = new pg.Client({ connectionString: sourceUrl.toString() });
  await compatibilityClient.connect();
  try {
    const latest = await compatibilityClient.query('SELECT migration_name FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL ORDER BY migration_name DESC LIMIT 1');
    assert.equal(latest.rows[0].migration_name, installedMigrations.at(-1));
    await compatibilityClient.query('DROP TABLE public."HospitalBackupRun"');
    await compatibilityClient.query('DELETE FROM public."_prisma_migrations" WHERE migration_name >= $1', ["20261115120000_hospital_backup_runs"]);
  } finally { await compatibilityClient.end(); }
  const snapshot = await createHospitalBackup(drive, key);
  await promisify(execFile)(process.execPath, [path.join(serverDirectory, "node_modules", "prisma", "build", "index.js"), "migrate", "deploy"], {
    cwd: serverDirectory, env: process.env, windowsHide: true,
  });
  await prisma.patient.update({ where: { id: patient.patient.id }, data: { firstName: "AfterSnapshot" } });
  await prisma.user.update({ where: { id: disabledUser.id }, data: { status: "INACTIVE" } });
  await prisma.role.update({ where: { code: "OPD_STAFF" }, data: { isActive: false } });
  await prisma.rolePermission.deleteMany({ where: {
    role: { code: "OPD_STAFF" }, permission: { code: "OPD_OPERATIONS_ACCESS" },
  } });
  await prisma.user.delete({ where: { id: deletedUser.id } });
  await prisma.userMfaFactor.update({ where: { userId: doctor.id }, data: {
    secretEnvelope: "synthetic-current-envelope", version: 2, lastAcceptedStep: 200n,
  } });
  await prisma.paymentRecord.update({ where: { id: cash.id }, data: {
    status: "VERIFIED", amountPaid: 200, paidAt: new Date(), externalReference: "fixture-hospital-receipt",
    verifiedById: adminUser.id, verifiedAt: new Date(),
  } });
  await prisma.paymentRecord.update({ where: { id: changed.id }, data: {
    amountDue: 300, amountPaid: 300, subtotal: 300, billRevision: 2, status: "VERIFIED",
  } });
  const missing = await bill(await visit("09:45"), { amountPaid: 200, status: "VERIFIED" });
  await prisma.notification.update({ where: { id: sms.id }, data: { status: "SENT" } });
  await fs.unlink(sourceFiles[1]); // Database safety capture still works when a source document needs repair.
  const rejected = await request("/admin/backups/hospital/" + snapshot.snapshotId + "/restore", token, "POST",
    { source: "local", confirmation: "wrong" });
  assert.equal(rejected.status, 400);
  assert.equal((await request("/admin/backups/hospital/" + snapshot.snapshotId + "/restore", token, "POST",
    { source: "local", confirmation: snapshot.snapshotId })).status, 409, "A passed copy test is required");
  const wrongKey = await execute(snapshot.snapshotId, { config: { ...config, key: randomBytes(32).toString("base64url") } });
  assert.equal(wrongKey.successful, false);
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: patient.patient.id } })).firstName, "AfterSnapshot");
  const maintenanceUrl = new URL(sourceUrl); maintenanceUrl.pathname = "/postgres"; maintenanceUrl.search = "";
  const rehearsal = await rehearseHospitalBackup({ source: {
    type: "local", snapshotId: snapshot.snapshotId, directory: path.join(drive, snapshot.snapshotId),
  }, key, maintenanceUrl: maintenanceUrl.toString(), reportDirectory: config.reportDirectory });
  assert.equal(rehearsal.successful, true, JSON.stringify(rehearsal));

  providerGate = new Promise(resolve => { releaseProvider = resolve; });
  const providerReached = new Promise(resolve => { reachedProvider = resolve; });
  const accepted = await request("/admin/backups/hospital/" + snapshot.snapshotId + "/restore", token, "POST",
    { source: "local", confirmation: snapshot.snapshotId });
  assert.equal(accepted.status, 202, JSON.stringify(accepted.data));
  const operation = (async () => {
    for (let attempt = 0; attempt < 1200; attempt++) {
      const state = await readHospitalRestoreState();
      if (state.restoreId === accepted.data.operation.id && ["REVIEW", "FAILED", "ROLLED_BACK", "RECOVERY_REQUIRED"].includes(state.phase)) {
        const available = await tryHospitalBackupLock();
        if (available) { await available.release(); return { successful: state.successful, phase: state.phase }; }
      }
      await delay(100);
    }
    throw new Error("Production recovery did not complete.");
  })();
  await Promise.race([providerReached, operation.then(result => { throw new Error("Restore stopped before provider check: " + JSON.stringify(result)); })]);
  assert.equal((await request("/maintenance", null)).data.active, true);
  const blocked = await request("/patient/payments", oldToken);
  assert.equal(blocked.status, 503);
  assert.equal(blocked.data.details.code, "SYSTEM_MAINTENANCE");
  assert.equal((await request("/webhooks/paymongo", null, "POST", {})).status, 503);
  assert.equal((await request("/auth/signup", null, "POST", {})).status, 503);
  let systemTaskRan = false;
  await runHospitalSystemTask(async () => { systemTaskRan = true; });
  assert.equal(systemTaskRan, false);
  await assert.rejects(() => prisma.patient.count(), /recovery is in progress/);
  releaseProvider();
  const successful = await operation;
  assert.equal(successful.successful, true, JSON.stringify(successful));
  let status = await hospitalRestoreStatus();
  assert.equal(status.phase, "REVIEW");
  assert.equal(status.financialReview.preservedReceipts, 1);
  assert.equal(status.financialReview.quarantinedBills, 1);
  assert.deepEqual(status.financialReview.missingBills.map(row => row.paymentId), [missing.id]);
  assert.deepEqual(status.providers.failed, [unavailableProvider.id]);
  assert(providerRequests > 0);
  await runPrivilegedRestore(async () => {
    assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: patient.patient.id } })).firstName, "Snapshot");
    assert.equal((await prisma.paymentRecord.findUniqueOrThrow({ where: { id: cash.id } })).externalReference, "fixture-hospital-receipt");
    assert.equal((await prisma.paymentRecord.findUniqueOrThrow({ where: { id: online.id } })).status, "VERIFIED");
    assert(await prisma.paymentCheckoutSession.count({ where: { paymentId: changed.id, reconciliationStatus: "PENDING" } }));
    assert.equal((await prisma.notification.findUniqueOrThrow({ where: { id: sms.id } })).status, "FAILED");
    assert.equal(await prisma.userAuthSession.count({ where: { revokedAt: null } }), 0);
    assert.equal(await prisma.userMfaSession.count({ where: { revokedAt: null } }), 0);
    assert.equal(await prisma.pwaOfflineDevice.count({ where: { revokedAt: null } }), 0);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: disabledUser.id } })).status, "INACTIVE");
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: deletedUser.id } })).status, "INACTIVE");
    const retainedFactor = await prisma.userMfaFactor.findUniqueOrThrow({ where: { userId: doctor.id } });
    assert.equal(retainedFactor.version, 2);
    assert.equal(retainedFactor.lastAcceptedStep, 200n);
    assert.equal(retainedFactor.secretEnvelope, "synthetic-current-envelope");
    const recovered = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: document.id } });
    assert.notEqual(recovered.documentStoragePath, sourceFiles[0]);
    sourceFiles.push(recovered.documentStoragePath);
    const retained = await prisma.medicalCertificateVersion.findFirstOrThrow({ where: { certificateId: certificate.id } });
    sourceFiles.push(retained.documentStoragePath);
    sourceFiles.push((await prisma.priorityRequest.findFirstOrThrow({ where: { appointmentId: appointment.id } })).documentStoragePath);
    assert.deepEqual(await fs.readFile(sourceFiles[0]), Buffer.from("%PDF-1.7\nSynthetic Current"));
    assert(objects.has(originalPictureId), "Original cloud photo remains available for rollback");
  });
  assert.equal((await request("/admin/backups/hospital/restore/status", oldToken)).status, 401);
  await assert.rejects(() => assertFreshRestoreAuthentication(new Date(0)), /invalid or expired/);
  await login();
  assert.equal((await request("/admin/backups/hospital/restore/decision", token, "POST",
    { restoreId: status.restoreId, decision: "reopen", acknowledgeRecovery: false })).status, 409);
  assert.equal((await finish("reopen")).active, false);
  await ensureSystemRoles();
  assert.equal((await prisma.role.findUniqueOrThrow({ where: { code: "OPD_STAFF" } })).isActive, false);
  assert.equal(await prisma.rolePermission.count({ where: {
    role: { code: "OPD_STAFF" }, permission: { code: "OPD_OPERATIONS_ACCESS" },
  } }), 0, "A restart cannot reactivate a disabled role or restore a withdrawn permission");
  await assert.rejects(() => generatePayMongoPaymentQr(secretary.id, unavailableProvider.id), /needs reconciliation/);
  await assert.rejects(() => verifySecretaryPayment(secretary.id, changed.id,
    { status: "REJECTED", rejectionReason: "Synthetic rejection" }), /reconciliation hold/);
  assert.equal((await request("/admin/backups/" + randomUUID() + "/restore", token, "POST", {
    confirmation: "RESTORE E-OPD DATABASE",
  })).status, 409, "Database-only restore cannot bypass the complete recovery workflow");
  assert.equal((await request("/admin/backups/hospital/restore/status", oldToken)).status, 401);

  // A post-cutover reader failure must recover the pre-restore clinical state automatically.
  await prisma.patient.update({ where: { id: patient.patient.id }, data: { firstName: "BeforeFailedRestore" } });
  failValidation = true;
  const failure = await execute(snapshot.snapshotId);
  failValidation = false;
  assert.equal(failure.successful, false);
  status = await hospitalRestoreStatus();
  assert.equal(status.phase, "ROLLED_BACK");
  await runPrivilegedRestore(async () => {
    assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: patient.patient.id } })).firstName, "BeforeFailedRestore");
  });
  await login();
  await finish("reopen");

  // A failed operator rollback keeps the hospital closed and offers an authenticated retry.
  assert.equal((await execute(snapshot.snapshotId)).successful, true);
  await login();
  const originalConfiguration = await fs.readFile(process.env.EOPD_HOSPITAL_BACKUP_CONFIG, "utf8");
  try {
    await fs.writeFile(process.env.EOPD_HOSPITAL_BACKUP_CONFIG,
      originalConfiguration.replace(key, randomBytes(32).toString("base64url")));
    const state = await readHospitalRestoreState();
    const failedRollback = await request("/admin/backups/hospital/restore/decision", token, "POST", {
      restoreId: state.restoreId, decision: "rollback", acknowledgeRecovery: false,
    });
    assert.equal(failedRollback.status, 503);
    assert.equal((await hospitalRestoreStatus()).phase, "RECOVERY_REQUIRED");
    assert.equal((await hospitalRestoreStatus()).canReopen, false);
  } finally { await fs.writeFile(process.env.EOPD_HOSPITAL_BACKUP_CONFIG, originalConfiguration); }
  assert.equal((await finish("rollback")).phase, "ROLLED_BACK");
  await login();
  await finish("reopen");

  // Restart recovery uses the durable external intent even when the process lost its in-memory job.
  const interrupted = await readHospitalRestoreState();
  await writeHospitalRestoreState({ ...interrupted, active: true, phase: "CUTOVER" });
  await recoverInterruptedHospitalRestore();
  assert.equal((await readHospitalRestoreState()).phase, "ROLLED_BACK");
  await login();
  await finish("reopen");
  const commandStatus = await promisify(execFile)(process.execPath,
    ["--import", "tsx", "scripts/hospital-recovery.js", "status", process.env.EOPD_HOSPITAL_BACKUP_CONFIG],
    { cwd: serverDirectory, env: process.env, windowsHide: true });
  assert.equal(JSON.parse(commandStatus.stdout).active, false);
  const maintenance = new URL(sourceUrl); maintenance.pathname = "/postgres";
  const client = new pg.Client({ connectionString: maintenance.toString() });
  await client.connect();
  try {
    assert.equal((await client.query("SELECT count(*)::int AS n FROM pg_database WHERE datname LIKE 'eopd_restore_%'")).rows[0].n, 0);
  } finally { await client.end(); }
  console.log("Production recovery passed snapshot verification, atomic replacement, file recovery, financial preservation/provider reconciliation, maintenance fences, session/PWA revocation, rollback and restart recovery in a disposable database.");
} finally {
  releaseProvider?.();
  server?.closeAllConnections();
  if (server) await new Promise(resolve => server.close(resolve));
  await prisma.$disconnect();
  storage.mock.restore(); network.mock.restore();
  sourceFiles.push(...(await readHospitalRestoreState()).createdFiles ?? []);
  for (const file of new Set(sourceFiles)) {
    if (path.dirname(path.resolve(file)) === medicalRequestDocumentDirectory ||
        path.dirname(path.resolve(file)).endsWith(path.join("storage", "priority-ids"))) {
      await fs.unlink(file).catch(error => { if (error.code !== "ENOENT") throw error; });
    }
  }
  const resolved = await fs.realpath(root);
  assert.equal(path.dirname(resolved), parent);
  assert(path.basename(resolved).startsWith("hospital-production-restore-"));
  await fs.rm(resolved, { recursive: true, force: true });
}
