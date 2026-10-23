import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { createLanTestDatabase } from "./support/lan-test-database.js";
import { accessFixture } from "./support/lan-access-fixtures.js";
import { guardedRestore } from "../../src/clinic-outage/restoreGuard.js";
import { withPreparationBarrier } from "../../src/clinic-outage/barrier.js";

const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const metadata = db => db.prisma.lanFenceDeployment.findUnique({ where: { id: 1 } });
async function clientFor(db) { const client = new pg.Client({ connectionString: db.url }); await client.connect(); return client; }
async function control(client, operation, token) {
  await client.query("SELECT pg_advisory_lock(1818324556,42)");
  try { return await client.query(`SELECT public."LanFence_restore_${operation}"($1::uuid)`, [token]); }
  finally { await client.query("SELECT pg_advisory_unlock(1818324556,42)"); }
}

test("schema without LAN protection keeps legacy restore callback behavior", async () => {
  const db = await createLanTestDatabase();
  try { assert.equal(await guardedRestore(db.url, async () => "legacy synthetic callback"), "legacy synthetic callback"); }
  finally { await db.close(); }
});

test("durable restore maintenance releases backend locks while excluding writers, activation, preparation and other restore owners", async () => {
  const db = await createCloudTestDatabase(), entered = deferred(), release = deferred();
  let old, restoring;
  try {
    const f = await accessFixture(db); old = await clientFor(db);
    await old.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    await old.query('SELECT "firstName" FROM "PatientProfile" WHERE id=$1', [f.ids.patient]);
    restoring = guardedRestore(db.url, async () => { entered.resolve(); await release.promise; return "synthetic restore completed"; });
    await entered.promise;
    const active = await metadata(db); assert.equal(active.maintenance, true); assert.ok(active.maintenanceToken);
    const { rows } = await db.client.query(`SELECT count(*)::integer AS count FROM pg_locks WHERE locktype='advisory'
      AND database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND classid=1818324556 AND objid=42 AND objsubid=2 AND mode='ExclusiveLock' AND granted`);
    assert.equal(rows[0].count, 0, "restore callback must not retain a database session barrier");
    await assert.rejects(db.client.query('UPDATE "PatientProfile" SET "firstName"="firstName" WHERE false'), /CLINIC_SCOPE_PAUSED/);
    await assert.rejects(db.prisma.lanScopeFence.create({ data: { scopeId: f.scopeId, serverId: f.serverId, epoch: 1n } }), /CLINIC_SCOPE_PAUSED/);
    let prepared = false, second = false;
    await assert.rejects(withPreparationBarrier(db.url, () => { prepared = true; }), /CLINIC_SCOPE_PAUSED/);
    await assert.rejects(guardedRestore(db.url, () => { second = true; }), /CLINIC_SCOPE_PAUSED/);
    assert.equal(prepared, false); assert.equal(second, false);
    assert.equal((await metadata(db)).maintenanceToken, active.maintenanceToken);
    await assert.rejects(old.query('UPDATE "PatientProfile" SET "firstName"="firstName" WHERE false'), error => error.code === "40001");
    await old.query("ROLLBACK");
    await control(db.client, "end", randomUUID());
    assert.equal((await metadata(db)).maintenanceToken, active.maintenanceToken);
    release.resolve(); assert.equal(await restoring, "synthetic restore completed");
    assert.equal((await metadata(db)).maintenance, false);
    await db.client.query('UPDATE "PatientProfile" SET "firstName"="firstName" WHERE false');
    await assert.rejects(guardedRestore(db.url, async () => { throw new Error("synthetic callback failure"); }), /synthetic callback failure/);
    assert.equal((await metadata(db)).maintenance, false);
    const successor = randomUUID();
    await guardedRestore(db.url, async () => {
      await control(db.client, "end", (await metadata(db)).maintenanceToken);
      await control(db.client, "begin", successor);
    });
    assert.equal((await metadata(db)).maintenanceToken, successor, "finally cannot clear a successor's ownership");
    await control(db.client, "end", successor);

    // Losing the owner process never treats a missing session as completed restore.
    const lost = await clientFor(db), token = randomUUID();
    try { await control(lost, "begin", token); } finally { await lost.end(); }
    assert.equal((await metadata(db)).maintenanceToken, token);
    await assert.rejects(guardedRestore(db.url, () => assert.fail("lost owner is still paused")), /CLINIC_SCOPE_PAUSED/);
    await control(db.client, "end", randomUUID());
    assert.equal((await metadata(db)).maintenance, true);
    await control(db.client, "end", token);
    assert.equal((await metadata(db)).maintenance, false);
    assert.ok((await metadata(db)).generation > active.generation);
  } finally {
    release.resolve(); await restoring?.catch(() => {}); await old?.query("ROLLBACK").catch(() => {}); await old?.end(); await db.close();
  }
});

test("first fence and restore serialize; retained CLOUD fence refuses actual backup entry before file lookup", async () => {
  const db = await createCloudTestDatabase(), entered = deferred(), release = deferred();
  const previous = Object.fromEntries(["DATABASE_URL", "NODE_ENV", "JWT_SECRET"].map(key => [key, process.env[key]]));
  let preparation, applicationDatabase;
  try {
    const f = await accessFixture(db);
    await db.prisma.lanClinicScope.update({ where: { id: f.scopeId }, data: { state: "CLOUD" } });
    // The preparation wins the actual exclusive lock before its first fence exists.
    preparation = withPreparationBarrier(db.url, async tx => {
      entered.resolve(); await release.promise;
      await tx.lanScopeFence.create({ data: { scopeId: f.scopeId, serverId: f.serverId, epoch: 1n } });
    });
    await entered.promise;
    let restored = false;
    const attempt = guardedRestore(db.url, () => { restored = true; });
    const rejected = assert.rejects(attempt, /CLINIC_SCOPE_PAUSED/);
    let waiting = false;
    for (let n = 0; n < 100 && !waiting; n++) {
      const result = await db.client.query(`SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%pg_advisory_lock(1818324556,42)%'`);
      waiting = result.rowCount > 0; if (!waiting) await new Promise(done => setTimeout(done, 10));
    }
    assert.equal(waiting, true, "restore must wait on the real in-flight preparation");
    release.resolve(); await preparation; await rejected;
    assert.equal(restored, false); assert.equal((await metadata(db)).maintenance, false);
    assert.equal(await db.prisma.lanScopeFence.count(), 1);
    Object.assign(process.env, { DATABASE_URL: db.url, NODE_ENV: "test", JWT_SECRET: "synthetic-restore-test-secret-minimum32" });
    const { restoreBackup } = await import("../../src/services/backupService.js");
    applicationDatabase = (await import("../../src/config/prisma.js")).rawPrisma;
    await assert.rejects(restoreBackup({ id: f.ids.user }, randomUUID()), /CLINIC_SCOPE_PAUSED/);
    // A deployment with sticky protection but a missing guard never uses legacy fallback.
    await db.client.query('DROP FUNCTION public."LanFence_restore_begin"(uuid)');
    await assert.rejects(guardedRestore(db.url, () => assert.fail("missing guard must not restore")), /restore guard migration required/);
  } finally {
    release.resolve(); await preparation?.catch(() => {}); await applicationDatabase?.$disconnect();
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await db.close();
  }
});
