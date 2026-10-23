import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { accessFixture } from "./support/lan-access-fixtures.js";
import { legacyFixture, insert } from "./support/lan-fixtures.js";
import { withPreparationBarrier } from "../../src/clinic-outage/barrier.js";
import { createCloudAuthority } from "../../src/clinic-outage/authority.js";

const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function clientFor(db) { const client = new pg.Client({ connectionString: db.url }); await client.connect(); return client; }
async function lockWait(db, pattern) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const { rows } = await db.client.query(`SELECT pid FROM pg_stat_activity WHERE datname=current_database()
      AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE $1`, [pattern]);
    if (rows.length) return rows;
    await delay(10);
  }
  throw new Error(`Expected a real PostgreSQL lock wait for ${pattern}.`);
}

test("preparation drains an actual old patient writer and starts a fresh snapshot; waiting writers cannot overlap exclusive proof", async () => {
  const db = await createCloudTestDatabase(), entered = deferred(), release = deferred();
  let oldWriter, newWriter, preparation, nextWrite;
  try {
    const ids = await legacyFixture(db.client); oldWriter = await clientFor(db); newWriter = await clientFor(db);
    await oldWriter.query("BEGIN");
    await oldWriter.query('UPDATE "PatientProfile" SET "firstName"=\'Committed before preparation\' WHERE id=$1', [ids.patient]);
    let callbackEntered = false;
    preparation = withPreparationBarrier(db.url, async tx => {
      const patient = await tx.patient.findUnique({ where: { id: ids.patient } });
      callbackEntered = true; entered.resolve(); await release.promise; return patient.firstName;
    });
    await lockWait(db, "%pg_advisory_lock(1818324556,42)%"); assert.equal(callbackEntered, false);
    await oldWriter.query("COMMIT"); await entered.promise;
    nextWrite = newWriter.query('UPDATE "PatientProfile" SET "firstName"="firstName" WHERE false');
    await lockWait(db, '%UPDATE "PatientProfile"%');
    const { rows } = await db.client.query(`SELECT mode,granted FROM pg_locks WHERE locktype='advisory'
      AND database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND classid=1818324556 AND objid=42 AND objsubid=2`);
    assert.equal(rows.filter(row => row.mode === "ExclusiveLock" && row.granted).length, 1);
    assert.equal(rows.filter(row => row.mode === "ShareLock" && row.granted).length, 0);
    assert.ok(rows.some(row => row.mode === "ShareLock" && !row.granted));
    release.resolve(); assert.equal(await preparation, "Committed before preparation"); await nextWrite;
    assert.equal((await db.prisma.lanFenceDeployment.findUnique({ where: { id: 1 } })).generation, 2n);
  } finally {
    release.resolve(); await oldWriter?.query("ROLLBACK").catch(() => {});
    await Promise.allSettled([preparation, nextWrite].filter(Boolean)); await oldWriter?.end(); await newWriter?.end(); await db.close();
  }
});

test("a repeatable-read snapshot from before activation cannot issue even a zero-row protected write afterward", async () => {
  const db = await createCloudTestDatabase(); let old;
  try {
    const ids = await legacyFixture(db.client); old = await clientFor(db);
    await old.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    await old.query('SELECT "firstName" FROM "PatientProfile" WHERE id=$1', [ids.patient]);
    await withPreparationBarrier(db.url, tx => tx.lanFenceDeployment.findUnique({ where: { id: 1 } }));
    await assert.rejects(old.query('UPDATE "PatientProfile" SET "firstName"="firstName" WHERE false'), error => error.code === "40001");
    await old.query("ROLLBACK");
    assert.equal((await db.prisma.lanFenceDeployment.findUnique({ where: { id: 1 } })).generation, 2n);
  } finally { await old?.query("ROLLBACK").catch(() => {}); await old?.end(); await db.close(); }
});

test("callback failures release the pinned backend and permit subsequent writers and preparation", async () => {
  const db = await createCloudTestDatabase();
  try {
    const ids = await legacyFixture(db.client);
    await assert.rejects(withPreparationBarrier(db.url, async tx => {
      await tx.patient.update({ where: { id: ids.patient }, data: { firstName: "Uncommitted callback" } });
      throw new Error("Synthetic preparation failure");
    }), /Synthetic preparation failure/);
    assert.equal((await db.prisma.patient.findUnique({ where: { id: ids.patient } })).firstName, "Test");
    await db.client.query('UPDATE "PatientProfile" SET "firstName"=\'After failed callback\' WHERE id=$1', [ids.patient]);
    assert.equal(await withPreparationBarrier(db.url, async tx => (await tx.patient.findUnique({ where: { id: ids.patient } })).firstName), "After failed callback");
    assert.equal((await db.prisma.lanFenceDeployment.findUnique({ where: { id: 1 } })).generation, 3n);
  } finally { await db.close(); }
});

test("RR snapshot opened inside the pinned preparation window cannot miss its newly installed fence", async () => {
  const db = await createCloudTestDatabase(); let old;
  try {
    const f = await accessFixture(db); old = await clientFor(db);
    const scope = await db.prisma.lanClinicScope.findUniqueOrThrow({ where: { id: f.scopeId } });
    await db.prisma.appointment.update({ where: { id: f.ids.appointment }, data: { appointmentDate: scope.clinicDate } });
    await db.prisma.queueSession.update({ where: { id: f.ids.session }, data: { queueDate: scope.clinicDate } });
    await db.client.query(await readFile(new URL("../../prisma/migrations/20261021180000_lan_domain_fences/migration.sql", import.meta.url), "utf8"));
    const observed = await withPreparationBarrier(db.url, async tx => {
      await old.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
      const { rows } = await old.query('SELECT generation,(SELECT count(*) FROM "LanScopeFence") AS fences FROM "LanFenceDeployment"');
      assert.equal(rows[0].generation, "1"); assert.equal(rows[0].fences, "0");
      await tx.lanClinicScope.update({ where: { id: f.scopeId }, data: { state: "CLOUD" } });
      await tx.lanScopeFence.create({ data: { scopeId: f.scopeId, serverId: f.serverId, epoch: 1n } });
      return "fresh protected preparation";
    });
    assert.equal(observed, "fresh protected preparation");
    await assert.rejects(old.query('UPDATE "PatientProfile" SET "firstName"=\'Must not bypass\' WHERE id=$1', [f.ids.patient]), error => error.code === "40001");
    await old.query("ROLLBACK");
    assert.equal((await db.prisma.patient.findUnique({ where: { id: f.ids.patient } })).firstName, "Test");
    await assert.rejects(db.client.query('UPDATE "PatientProfile" SET "firstName"=\'New old writer\' WHERE id=$1', [f.ids.patient]), /CLINIC_SCOPE_PAUSED/);
  } finally { await old?.query("ROLLBACK").catch(() => {}); await old?.end(); await db.close(); }
});

test("lock timeout and dedicated backend termination never return a preparation proof or leak the exclusive lock", async () => {
  const db = await createCloudTestDatabase(); let writer;
  try {
    const ids = await legacyFixture(db.client); writer = await clientFor(db);
    await writer.query("BEGIN"); await writer.query('UPDATE "PatientProfile" SET "firstName"="firstName" WHERE id=$1', [ids.patient]);
    let called = false;
    await assert.rejects(withPreparationBarrier(db.url, async () => { called = true; return "must-not-return"; }, { timeoutMs: 100 }));
    assert.equal(called, false); await writer.query("ROLLBACK");
    await assert.rejects(withPreparationBarrier(db.url, async () => {
      await delay(150); return "must-not-return-after-callback-timeout";
    }, { timeoutMs: 50 }));
    let pid;
    await assert.rejects(withPreparationBarrier(db.url, async tx => {
      [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
      assert.equal((await db.client.query("SELECT pg_terminate_backend($1) AS terminated", [pid])).rows[0].terminated, true);
      return "must-not-return-after-backend-loss"; // The barrier itself must detect its lost pin after callback completion.
    }));
    const locks = await db.client.query(`SELECT 1 FROM pg_locks WHERE pid=$1 AND locktype='advisory'
      AND classid=1818324556 AND objid=42 AND objsubid=2 AND granted`, [pid]);
    assert.equal(locks.rows.length, 0);
    await db.client.query('UPDATE "PatientProfile" SET "firstName"="firstName" WHERE id=$1', [ids.patient]);
    assert.equal(await withPreparationBarrier(db.url, async () => "fresh-after-loss"), "fresh-after-loss");
  } finally { await writer?.query("ROLLBACK").catch(() => {}); await writer?.end(); await db.close(); }
});

test("deployment metadata and intent dirty evidence cannot regress or be forged", async () => {
  const db = await createCloudTestDatabase();
  try {
    const at = Date.now(), f = await accessFixture(db, at);
    await db.client.query('UPDATE "LanClinicScope" SET state=\'CLOUD\' WHERE id=$1', [f.scopeId]);
    await insert(db.client, "LanScopeFence", { scopeId: f.scopeId, serverId: f.serverId, epoch: "1" });
    const authority = createCloudAuthority({ database: db.prisma, signer: f.signer, buildSnapshot: async () => {}, now: () => at });
    const intentId = randomUUID(); await authority.reserve([{ scopeId: f.scopeId, intentId }], "a".repeat(64));
    await assert.rejects(db.client.query('SELECT public."LanFence_bump"()'), /exclusive deployment barrier/);
    await assert.rejects(db.client.query('DELETE FROM "LanFenceDeployment"'));
    await assert.rejects(db.client.query('UPDATE "LanFenceDeployment" SET generation=generation WHERE id=1'));
    await assert.rejects(db.client.query('UPDATE "LanFenceDeployment" SET id=2 WHERE id=1'));
    await assert.rejects(db.client.query('UPDATE "LanWriteIntent" SET "hasDomainWrites"=true WHERE id=$1', [intentId]));
    await db.client.query("BEGIN");
    await db.client.query('UPDATE "LanWriteIntent" SET state=\'ACKNOWLEDGED\', "blockedAck"=\'{}\', "ownerXid"=pg_current_xact_id()::text WHERE id=$1', [intentId]);
    await db.client.query('UPDATE "LanWriteIntent" SET "hasDomainWrites"=true WHERE id=$1', [intentId]);
    await assert.rejects(db.client.query('UPDATE "LanWriteIntent" SET "hasDomainWrites"=false WHERE id=$1', [intentId]), /cannot be forged or regress/);
    await db.client.query("ROLLBACK");
    assert.equal((await db.prisma.lanWriteIntent.findUnique({ where: { id: intentId } })).hasDomainWrites, false);
    assert.equal((await db.prisma.lanFenceDeployment.findUnique({ where: { id: 1 } })).generation, 0n);
  } finally { await db.client.query("ROLLBACK"); await db.close(); }
});

test("restricted role can execute the guarded security-definer functions without metadata UPDATE privilege", async t => {
  const db = await createCloudTestDatabase(), role = `eopd_lan_test_${randomUUID().replaceAll("-", "")}`;
  let created = false;
  try {
    const { rows } = await db.client.query("SELECT rolcreaterole OR rolsuper AS permitted FROM pg_roles WHERE rolname=current_user");
    if (!rows[0].permitted) { t.skip("Disposable database account lacks CREATEROLE; restricted-role proof was not run."); return; }
    assert.match(role, /^eopd_lan_test_[a-f0-9]{32}$/);
    await db.client.query(`CREATE ROLE "${role}" NOLOGIN`); created = true;
    await db.client.query(`GRANT USAGE ON SCHEMA public TO "${role}"`);
    await db.client.query(`GRANT SELECT ON "LanFenceDeployment" TO "${role}"`);
    await db.client.query(`GRANT EXECUTE ON FUNCTION public."LanFence_shared"(),public."LanFence_bump"() TO "${role}"`);
    await db.client.query(`SET ROLE "${role}"`);
    await assert.rejects(db.client.query('UPDATE "LanFenceDeployment" SET generation=generation+1 WHERE id=1'), error => error.code === "42501");
    assert.equal((await db.client.query('SELECT public."LanFence_shared"() AS generation')).rows[0].generation, "0");
    await assert.rejects(db.client.query('SELECT public."LanFence_bump"()'), /exclusive deployment barrier/);
    await db.client.query("SELECT pg_advisory_lock(1818324556,42)");
    assert.equal((await db.client.query('SELECT public."LanFence_bump"() AS generation')).rows[0].generation, "1");
    await db.client.query("SELECT pg_advisory_unlock(1818324556,42)");
  } finally {
    await db.client.query("RESET ROLE"); await db.client.query("SELECT pg_advisory_unlock_all()");
    if (created) { await db.client.query(`DROP OWNED BY "${role}"`); await db.client.query(`DROP ROLE "${role}"`); }
    await db.close();
  }
});
