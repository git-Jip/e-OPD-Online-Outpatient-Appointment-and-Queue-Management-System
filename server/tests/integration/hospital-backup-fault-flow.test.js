import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { mock } from "node:test";
import pg from "pg";

const databaseUrl = new URL(process.env.DATABASE_URL);
assert(["localhost", "127.0.0.1"].includes(databaseUrl.hostname));
assert.match(databaseUrl.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
const parent = await fs.realpath(os.tmpdir());
const root = await fs.mkdtemp(path.join(parent, "eopd-backup-fault-"));
process.env.EOPD_HOSPITAL_BACKUP_CONFIG = path.join(root, "backup.env");
const { prisma } = await import("../../src/config/prisma.js");
const { runHospitalBackupCycle } = await import("../../src/services/hospitalBackupCycle.js");
const { tryHospitalBackupLock } = await import("../../src/services/hospitalBackupLock.js");
const { verifyHospitalBackup } = await import("../../src/services/hospitalBackupService.js");
const config = { spool: path.join(root, "spool"), localDirectory: path.join(root, "drive"),
  key: "synthetic-backup-fault-recovery-key", b2: { retention: {} } };
let now = new Date(Math.floor(Date.now() / 1800000) * 1800000);
const uploaded = new Set();
const calls = [];
let loseLease = false, leaseAvailable = true;
const b2 = {
  async publish(snapshot) {
    calls.push(snapshot.catalog.snapshotId);
    uploaded.add(snapshot.catalog.snapshotId);
    if (loseLease) leaseAvailable = false;
  },
  async prune() { throw new Error("No current backup should be selected for retention"); },
  async storedBytes() { return 4096n; },
};
const leaseCheck = async () => { if (!leaseAvailable) throw new Error("Simulated lost backup lease"); };
const cycle = () => runHospitalBackupCycle({ database: prisma, config: { ...config }, b2: { ...b2 }, clock: () => now, assertLease: leaseCheck });
try {
  // Unplugged storage must not prevent the independent offsite copy.
  const missing = await cycle();
  assert.equal(missing.localVerifiedAt, null);
  assert(missing.offsiteVerifiedAt);
  assert.equal(missing.completedAt, null);
  assert.equal(missing.localFailure, "LOCAL_COPY");
  assert.equal(calls.length, 1);
  const staged = path.join(config.spool, missing.snapshotId);
  await verifyHospitalBackup(staged, config.key);
  now = missing.retryAt;
  await fs.mkdir(config.localDirectory);

  // Fill the destination after copying one component, leaving a restartable partial copy.
  const originalCopy = fs.copyFile;
  let copies = 0;
  const full = mock.method(fs, "copyFile", async (source, destination, ...args) => {
    if (path.dirname(destination).startsWith(path.join(config.localDirectory, ".incoming-")) && ++copies === 2) {
      throw Object.assign(new Error("Simulated full USB drive"), { code: "ENOSPC" });
    }
    return originalCopy(source, destination, ...args);
  });
  const diskFull = await cycle();
  full.mock.restore();
  assert.equal(diskFull.attemptCount, 2);
  assert.equal(diskFull.completedAt, null);
  assert.equal(diskFull.localVerifiedAt, null);
  assert.equal(calls.length, 1, "A completed offsite delivery is not repeated");
  assert((await fs.readdir(path.join(config.localDirectory, ".incoming-" + missing.snapshotId))).length > 0);
  await assert.rejects(fs.access(path.join(config.localDirectory, missing.snapshotId)), { code: "ENOENT" });

  // A fresh invocation uses persisted run state after a process restart.
  now = diskFull.retryAt;
  const resumed = await cycle();
  assert.equal(resumed.snapshotId, missing.snapshotId);
  assert.equal(resumed.attemptCount, 3);
  assert(resumed.completedAt && resumed.localVerifiedAt && resumed.offsiteVerifiedAt);
  assert.equal(resumed.localFailure, null);
  await verifyHospitalBackup(path.join(config.localDirectory, resumed.snapshotId), config.key);
  assert.deepEqual(await fs.readdir(config.spool), []);

  // A server losing its advisory lease cannot commit an untracked offsite success.
  now = new Date(now.getTime() + 1800000);
  loseLease = true;
  await assert.rejects(cycle(), /lost backup lease/);
  let interrupted = await prisma.hospitalBackupRun.findFirstOrThrow({ orderBy: { scheduledAt: "desc" } });
  assert(interrupted.localVerifiedAt);
  assert.equal(interrupted.offsiteVerifiedAt, null);
  assert.equal(interrupted.completedAt, null);
  loseLease = false; leaseAvailable = true;
  now = interrupted.retryAt;
  const retried = await cycle();
  assert(retried.completedAt);
  assert.equal(retried.snapshotId, interrupted.snapshotId);
  assert.equal(uploaded.size, 2);

  const lease = await tryHospitalBackupLock();
  assert(lease);
  try {
    assert.equal(await tryHospitalBackupLock(), null, "A second worker cannot start a simultaneous backup");
    const client = new pg.Client({ connectionString: databaseUrl.toString() });
    await client.connect();
    try { await client.query("SELECT pg_terminate_backend($1)", [lease.pid]); }
    finally { await client.end(); }
    await assert.rejects(lease.assertLease(), /lost|terminated|closed/i);
  } finally { await lease.release().catch(() => {}); }
  const next = await tryHospitalBackupLock();
  assert(next, "A crashed worker's lock is released by PostgreSQL");
  await next.release();
  console.log("Backup failure drills passed missing USB storage, full disk, restart with partial copy, lost lease and duplicate-worker exclusion.");
} finally {
  mock.restoreAll();
  await prisma.$disconnect();
  const resolved = await fs.realpath(root);
  assert.equal(path.dirname(resolved), parent);
  assert(path.basename(resolved).startsWith("eopd-backup-fault-"));
  await fs.rm(resolved, { recursive: true, force: true });
}
