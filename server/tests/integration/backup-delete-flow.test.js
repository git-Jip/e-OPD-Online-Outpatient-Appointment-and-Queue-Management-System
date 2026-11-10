import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";

const databaseUrl = new URL(process.env.DATABASE_URL);
assert.ok(["localhost", "127.0.0.1"].includes(databaseUrl.hostname));
assert.match(databaseUrl.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/u);
const directory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-backup-delete-"));
const managedDirectory = path.join(directory, "backups");
process.env.BACKUP_DIRECTORY = managedDirectory;
await fs.mkdir(managedDirectory);
const { app } = await import("../../src/app.js");
const { prisma } = await import("../../src/config/prisma.js");
const { ensureSystemRoles } = await import("../../src/services/roleService.js");
let server;
let origin;
let admin;
const originalUnlink = fs.unlink;

async function request(route, token, method = "GET", data) {
  const response = await fetch(`${origin}${route}`, { method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
  return { status: response.status, body: response.headers.get("content-type")?.includes("application/json") ? await response.json() : await response.arrayBuffer() };
}

async function fixture(status = "COMPLETED", { missing = false, storagePath, fileName } = {}) {
  const id = randomUUID();
  const name = fileName || `${id}.dump.enc`;
  const target = storagePath || path.join(managedDirectory, name);
  if (!missing) await fs.writeFile(target, "fictional encrypted backup fixture");
  return prisma.backupRecord.create({ data: { id, fileName: name, storagePath: target, status, createdById: admin.id } });
}

try {
  await ensureSystemRoles();
  const password = "BackupFixture123!";
  const passwordHash = await hash(password, 4);
  for (const role of ["ADMIN", "PATIENT"]) {
    const record = await prisma.user.create({ data: { email: `backup-${role.toLowerCase()}@eopd.test`, passwordHash,
      termsVersion: "1.0", termsAcceptedAt: new Date(), role: { connect: { code: role } } } });
    if (role === "ADMIN") admin = record;
  }
  server = app.listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  origin = `http://127.0.0.1:${server.address().port}/api`;
  const login = async role => {
    const response = await request("/auth/login", null, "POST", { email: `backup-${role.toLowerCase()}@eopd.test`, password });
    assert.equal(response.status, 200);
    return response.body.accessToken;
  };
  const token = await login("ADMIN");
  const patientToken = await login("PATIENT");
  const remove = ids => request("/admin/backups", token, "DELETE", { backupIds: ids });
  const kept = await fixture();
  const completed = await fixture();
  const failed = await fixture("FAILED", { missing: true });
  const restored = await fixture("RESTORED");
  const pending = await fixture("PENDING");
  assert.equal((await request("/admin/backups", null, "DELETE", { backupIds: [kept.id] })).status, 401);
  assert.equal((await request("/admin/backups", patientToken, "DELETE", { backupIds: [kept.id] })).status, 403);
  for (const ids of [[], ["not-an-id"], Array.from({ length: 101 }, () => randomUUID())]) assert.equal((await remove(ids)).status, 400);
  const result = await remove([completed.id, failed.id, restored.id, completed.id]);
  assert.equal(result.status, 200);
  assert.deepEqual(new Set(result.body.deletedIds), new Set([completed.id, failed.id, restored.id]));
  assert.deepEqual(result.body.failures, []);
  for (const record of [completed, failed, restored]) {
    assert.equal(await prisma.backupRecord.findUnique({ where: { id: record.id } }), null);
    await assert.rejects(fs.access(record.storagePath), { code: "ENOENT" });
    const audits = await prisma.auditTrail.findMany({ where: { action: "BACKUP_DELETED", entityId: record.id } });
    assert.equal(audits.length, 1);
    assert.equal(audits[0].actorUserId, admin.id);
    assert.equal(audits[0].outcome, "SUCCESS");
  }
  await fs.access(kept.storagePath);
  assert.equal((await request(`/admin/backups/${kept.id}/download`, token)).status, 200);
  const partial = await remove([pending.id, randomUUID()]);
  assert.equal(partial.body.deletedIds.length, 0);
  assert.equal(partial.body.failures.length, 2);
  assert.equal((await prisma.backupRecord.findUniqueOrThrow({ where: { id: pending.id } })).status, "PENDING");
  await fs.access(pending.storagePath);

  // Another list entry referencing the same file must keep that file available.
  const shared = await fixture();
  const otherReference = await fixture("RESTORED", { fileName: shared.fileName, storagePath: shared.storagePath, missing: true });
  assert.deepEqual((await remove([shared.id])).body.deletedIds, [shared.id]);
  await fs.access(otherReference.storagePath);
  assert.deepEqual((await remove([otherReference.id])).body.deletedIds, [otherReference.id]);
  await assert.rejects(fs.access(shared.storagePath), { code: "ENOENT" });

  const outside = await fixture("FAILED", { fileName: "outside.dump.enc", storagePath: path.join(directory, "outside.dump.enc") });
  assert.equal((await remove([outside.id])).body.failures.length, 1);
  await fs.access(outside.storagePath);
  assert.ok(await prisma.backupRecord.findUnique({ where: { id: outside.id } }));
  const linkedDirectory = path.join(managedDirectory, "linked");
  await fs.symlink(directory, linkedDirectory, process.platform === "win32" ? "junction" : "dir");
  const linked = await fixture("FAILED", { fileName: outside.fileName, storagePath: path.join(linkedDirectory, outside.fileName), missing: true });
  assert.equal((await remove([linked.id])).body.failures.length, 1);
  await fs.access(outside.storagePath);
  await fs.unlink(linkedDirectory).catch(async error => {
    if (process.platform !== "win32") throw error;
    await fs.rmdir(linkedDirectory);
  });

  const auditFailure = await fixture();
  await prisma.$executeRaw`ALTER TABLE "AuditLog" ADD CONSTRAINT backup_delete_test_failure CHECK (action <> 'BACKUP_DELETED') NOT VALID`;
  try {
    assert.equal((await remove([auditFailure.id])).body.failures.length, 1);
    await fs.access(auditFailure.storagePath);
    assert.ok(await prisma.backupRecord.findUnique({ where: { id: auditFailure.id } }));
  } finally { await prisma.$executeRaw`ALTER TABLE "AuditLog" DROP CONSTRAINT backup_delete_test_failure`; }

  const fileFailure = await fixture();
  fs.unlink = async target => {
    if (target === fileFailure.storagePath) throw Object.assign(new Error("fixture file refusal"), { code: "EACCES" });
    return originalUnlink(target);
  };
  const refused = await remove([fileFailure.id]);
  fs.unlink = originalUnlink;
  assert.equal(refused.body.failures.length, 1);
  await fs.access(fileFailure.storagePath);
  assert.ok(await prisma.backupRecord.findUnique({ where: { id: fileFailure.id } }));
  assert.equal(await prisma.auditTrail.count({ where: { action: "BACKUP_DELETED", entityId: fileFailure.id } }), 0);
  assert.deepEqual((await remove([fileFailure.id])).body.deletedIds, [fileFailure.id]);

  // A deletion in progress shares the existing create/restore exclusion guard.
  const held = await fixture();
  let release;
  let started;
  const waiting = new Promise(resolve => { release = resolve; });
  const observed = new Promise(resolve => { started = resolve; });
  fs.unlink = async target => {
    if (target === held.storagePath) { started(); await waiting; }
    return originalUnlink(target);
  };
  const inProgress = remove([held.id]);
  await observed;
  try {
    assert.equal((await request("/admin/backups", token, "POST")).status, 409);
    assert.equal((await request(`/admin/backups/${kept.id}/restore`, token, "POST", { confirmation: "RESTORE E-OPD DATABASE" })).status, 409);
  } finally { release(); }
  assert.deepEqual((await inProgress).body.deletedIds, [held.id]);
  fs.unlink = originalUnlink;

  const permission = await prisma.permission.findUniqueOrThrow({ where: { code: "MANAGE_BACKUPS" } });
  await prisma.rolePermission.delete({ where: { roleId_permissionId: { roleId: admin.roleId, permissionId: permission.id } } });
  assert.equal((await remove([kept.id])).status, 403);
  await fs.access(kept.storagePath);
  assert.ok(await prisma.backupRecord.findUnique({ where: { id: kept.id } }));
  assert.equal(await prisma.user.count(), 2);
  console.log("Backup deletion integration passed: bulk/duplicate selection, missing files, audit, authorization, pending protection, shared files, path/link boundaries, rollback, retry, and maintenance exclusion.");
} finally {
  fs.unlink = originalUnlink;
  if (server) await new Promise(resolve => server.close(resolve));
  await prisma.$disconnect();
  const relative = path.relative(os.tmpdir(), path.resolve(directory));
  assert.ok(relative && !relative.startsWith("..") && !path.isAbsolute(relative) && path.basename(directory).startsWith("eopd-backup-delete-"));
  await fs.rm(directory, { recursive: true, force: true });
}
