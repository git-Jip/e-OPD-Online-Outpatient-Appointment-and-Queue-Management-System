import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { prisma } from "../../src/config/prisma.js";
import { notifyAdministrators } from "../../src/services/adminNotificationService.js";
import { notifyHospitalBackupHealth, runHospitalBackupCycle } from "../../src/services/hospitalBackupCycle.js";
import { backupIntervalMs } from "../../src/services/hospitalBackupPolicy.js";
import { newHospitalBackupId } from "../../src/services/hospitalBackupService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const databaseUrl = new URL(process.env.DATABASE_URL);
if (!["localhost", "127.0.0.1"].includes(databaseUrl.hostname) ||
    !/^\/eopd_fixture_[a-f0-9]{16}_test$/.test(databaseUrl.pathname)) {
  throw new Error("Hospital backup scheduler tests require a disposable local database.");
}

const parent = await fs.realpath(os.tmpdir());
const directory = await fs.mkdtemp(path.join(parent, "hospital-backup-flow-"));
const config = {
  spool: path.join(directory, "spool"),
  localDirectory: path.join(directory, "drive"),
  key: "synthetic-hospital-backup-verification-key",
  b2: { retention: {} },
};

try {
  await fs.mkdir(config.localDirectory);
  await ensureSystemRoles();
  const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: "ADMIN" } });
  const patientRole = await prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } });
  const createUser = (roleId, status) => prisma.user.create({ data: {
    email: randomUUID() + "@eopd.test", roleId, status, termsAcceptedAt: new Date(), termsVersion: "1.0",
  } });
  const [adminOne, adminTwo, inactiveAdmin, patient] = await Promise.all([
    createUser(adminRole.id, "ACTIVE"), createUser(adminRole.id, "ACTIVE"),
    createUser(adminRole.id, "INACTIVE"), createUser(patientRole.id, "ACTIVE"),
  ]);
  const legacy = await prisma.backupRecord.create({ data: {
    fileName: "legacy.enc", storagePath: "fixture/legacy.enc", status: "COMPLETED",
    createdById: adminOne.id,
  } });

  let now = new Date(Math.floor(Date.now() / backupIntervalMs) * backupIntervalMs);
  const older = new Date(now.getTime() - 9 * 24 * 60 * 60 * 1000);
  older.setUTCHours(2, 0, 0, 0);
  async function previousCopy(capturedAt) {
    const snapshotId = newHospitalBackupId(capturedAt);
    const location = path.join(config.localDirectory, snapshotId);
    await fs.mkdir(location);
    const bytes = Buffer.from(JSON.stringify({ snapshotId }));
    await fs.writeFile(path.join(location, "catalog.json"), bytes);
    await prisma.hospitalBackupRun.create({ data: {
      scheduledAt: capturedAt, snapshotId, capturedAt, snapshotBytes: BigInt(bytes.length), attemptCount: 1,
      localVerifiedAt: capturedAt, offsiteVerifiedAt: capturedAt, completedAt: capturedAt,
    } });
    return { snapshotId, location, bytes: BigInt(bytes.length) };
  }
  const oldCopy = await previousCopy(older);
  const dailyCopy = await previousCopy(new Date(older.getTime() + backupIntervalMs));

  const uploads = [];
  const retirements = [];
  let outage = true;
  const b2 = {
    async publish(snapshot) {
      uploads.push(snapshot.catalog.snapshotId);
      if (outage) throw Object.assign(new Error("Simulated Backblaze outage"), { code: "B2_REQUEST_FAILED" });
    },
    async prune(id) {
      retirements.push(id);
      return true;
    },
    async storedBytes() { return 4096n; },
  };
  const cycle = () => runHospitalBackupCycle({
    database: prisma, config, b2, clock: () => now, assertLease: async () => {},
  });

  const first = await cycle();
  assert.equal(first.attemptCount, 1);
  assert(first.localVerifiedAt);
  assert.equal(first.offsiteVerifiedAt, null);
  assert.equal(first.offsiteFailure, "B2_REQUEST_FAILED");
  assert(first.localStoredBytes > 0n);
  assert.equal(first.completedAt, null);
  assert.deepEqual(retirements, []);
  await fs.access(oldCopy.location);

  await notifyHospitalBackupHealth(prisma, now, notifyAdministrators);
  await notifyHospitalBackupHealth(prisma, now, notifyAdministrators);
  for (const person of [adminOne, adminTwo, inactiveAdmin, patient]) {
    const key = "admin:hospital-backup-failure:offsiteFailure:" + first.scheduledAt.toISOString() + ":" + person.id;
    assert.equal(await prisma.notification.count({ where: { deduplicationKey: key, channel: "IN_APP" } }),
      [adminOne.id, adminTwo.id].includes(person.id) ? 1 : 0);
  }
  now = new Date(first.retryAt.getTime() - 1000);
  assert.equal((await cycle()).attemptCount, 1);

  now = first.retryAt;
  outage = false;
  const recovered = await cycle();
  assert.equal(recovered.attemptCount, 2);
  assert.equal(recovered.snapshotId, first.snapshotId);
  assert.deepEqual(recovered.localVerifiedAt, first.localVerifiedAt);
  assert(recovered.completedAt && recovered.offsiteVerifiedAt && recovered.maintenanceAt);
  assert.equal(recovered.offsiteFailure, null);
  assert.equal(recovered.maintenanceFailure, null);
  assert.equal(recovered.retryAt, null);
  assert.equal(recovered.localStoredBytes, recovered.snapshotBytes + dailyCopy.bytes);
  assert.equal(recovered.offsiteStoredBytes, 4096n);
  assert.deepEqual(uploads, [first.snapshotId, first.snapshotId]);
  assert.deepEqual(retirements, [oldCopy.snapshotId]);
  await assert.rejects(fs.access(oldCopy.location), { code: "ENOENT" });
  await fs.access(dailyCopy.location);
  await fs.access(path.join(config.localDirectory, recovered.snapshotId, "catalog.json"));
  assert.deepEqual(await fs.readdir(config.spool), []);
  assert.equal((await cycle()).attemptCount, 2);

  const overdueAt = new Date(recovered.capturedAt.getTime() + 60 * 60 * 1000);
  await notifyHospitalBackupHealth(prisma, overdueAt, notifyAdministrators);
  await notifyHospitalBackupHealth(prisma, overdueAt, notifyAdministrators);
  for (const user of [adminOne, adminTwo]) {
    for (const destination of ["localVerifiedAt", "offsiteVerifiedAt"]) {
      const key = "admin:hospital-backup-overdue:" + destination + ":" + recovered.capturedAt.toISOString() + ":" + user.id;
      assert.equal(await prisma.notification.count({ where: { deduplicationKey: key, channel: "IN_APP" } }), 1);
    }
  }

  await assert.rejects(prisma.$transaction(async transaction => {
    // Rehearse removing the additive tracking table in this disposable database only.
    await transaction.$executeRawUnsafe('DROP TABLE "HospitalBackupRun"');
    const olderAppRow = await transaction.backupRecord.findUniqueOrThrow({ where: { id: legacy.id } });
    assert.equal(olderAppRow.fileName, "legacy.enc");
    throw new Error("rollback fixture");
  }), { message: "rollback fixture" });
  assert.equal(await prisma.hospitalBackupRun.count(), 3);
  console.log("Hospital backup migration, retry, verified delivery, retention, admin alerts and rollback rehearsal passed.");
} finally {
  await prisma.$disconnect();
  const resolved = await fs.realpath(directory);
  if (path.dirname(resolved) === parent && path.basename(resolved).startsWith("hospital-backup-flow-")) {
    await fs.rm(resolved, { recursive: true, force: true });
  }
}
