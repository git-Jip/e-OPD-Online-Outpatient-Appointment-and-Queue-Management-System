import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import { readFile } from "node:fs/promises";
import { createLanTestDatabase, installLegacySchema, applyLanMigrations, localTestAdminUrl } from "./support/lan-test-database.js";
import { insert, legacyFixture, oldEvidence } from "./support/lan-fixtures.js";

test("database harness refuses nonlocal hosts and connection overrides", async () => {
  for (const url of ["postgresql://user:pass@example.com/clinic", "postgresql://user:pass@127.0.0.1/clinic?host=example.com",
    "postgresql://user:pass@localhost/clinic?options=-crole=other", "file:///clinic"]) {
    await assert.rejects(localTestAdminUrl(url));
  }
  assert.equal((await localTestAdminUrl("postgresql://u:p@localhost/clinic?schema=public")).pathname, "/postgres");
});

test("additive authority migrations preserve legacy records and reject competing/mismatched scopes", async () => {
  const db = await createLanTestDatabase();
  try {
    await installLegacySchema(db.client);
    const ids = await legacyFixture(db.client);
    const before = await oldEvidence(db.client);
    await applyLanMigrations(db.client);
    assert.deepEqual(await oldEvidence(db.client), before);
    const serverId = randomUUID(), otherServer = randomUUID(), scopeId = randomUUID();
    for (const id of [serverId, otherServer]) await insert(db.client, "LanServer", {
      id, installationId: randomUUID(), publicKeyId: id, publicKey: { kty: "EC" },
    });
    const scope = { id: scopeId, doctorId: ids.doctor, clinicDate: "2026-10-21", serverId };
    const rival = new pg.Client({ connectionString: db.url });
    await rival.connect();
    try {
      const results = await Promise.allSettled([insert(db.client, "LanClinicScope", scope),
        insert(rival, "LanClinicScope", { ...scope, id: randomUUID(), serverId: otherServer })]);
      assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
      assert.equal(results.find((item) => item.status === "rejected").reason.code, "23505");
    } finally { await rival.end(); }
    const actual = (await db.client.query('SELECT * FROM "LanClinicScope"')).rows[0];
    const preparation = { id: randomUUID(), scopeId: actual.id, serverId: actual.serverId, epoch: "1",
      userId: ids.user, deviceId: randomUUID(), roleCode: "DOCTOR", manifestHash: "a".repeat(64), checkpoint: "0",
      preparedAt: "2026-10-21T02:00:00Z", expiresAt: "2026-10-21T14:00:00Z" };
    await insert(db.client, "LanPreparation", preparation);
    for (const changed of [{ serverId: actual.serverId === serverId ? otherServer : serverId },
      { epoch: "2" }, { expiresAt: "2026-10-21T16:00:01Z" }, { roleCode: "PATIENT" }]) {
      await assert.rejects(insert(db.client, "LanPreparation", { ...preparation, id: randomUUID(), ...changed }));
    }
    await db.client.query('UPDATE "LanClinicScope" SET epoch = 2 WHERE id = $1', [actual.id]);
    const unreferencedScope = randomUUID();
    await insert(db.client, "LanClinicScope", { id: unreferencedScope, doctorId: ids.doctor,
      clinicDate: "2026-10-22", serverId: actual.serverId, epoch: "2" });
    await assert.rejects(db.client.query('DELETE FROM "LanClinicScope" WHERE id = $1', [unreferencedScope]));
    await assert.rejects(db.client.query('DELETE FROM "LanClinicScope" WHERE id = $1', [actual.id]));
    await assert.rejects(db.client.query('DELETE FROM "LanPreparation" WHERE id = $1', [preparation.id]));
    await assert.rejects(db.client.query('UPDATE "LanClinicScope" SET epoch = 1 WHERE id = $1', [actual.id]));
    await assert.rejects(db.client.query('UPDATE "LanClinicScope" SET epoch = 4 WHERE id = $1', [actual.id]));
    await assert.rejects(db.client.query('UPDATE "LanPreparation" SET "manifestHash" = $1 WHERE id = $2', ["b".repeat(64), preparation.id]));
    await assert.rejects(db.client.query('DELETE FROM "LanServer" WHERE id = $1', [actual.serverId]));
    const checkpoint = { id: randomUUID(), scopeId: actual.id, serverId: actual.serverId, epoch: "2",
      intentId: randomUUID(), previousSequence: "0", sequence: "1", committed: true, payloadHash: "c".repeat(64) };
    await insert(db.client, "LanCloudCheckpoint", checkpoint);
    assert.equal((await db.client.query('SELECT checkpoint FROM "LanClinicScope" WHERE id = $1', [actual.id])).rows[0].checkpoint, "1");
    await db.client.query(`INSERT INTO "LanCloudCheckpoint" (id,"scopeId","serverId",epoch,"intentId","previousSequence",sequence,committed,"payloadHash")
      VALUES ($1,$2,$3,2,$4,1,2,true,$5) ON CONFLICT ("scopeId",epoch,"intentId") DO NOTHING`,
    [randomUUID(), actual.id, actual.serverId, checkpoint.intentId, "d".repeat(64)]);
    assert.equal((await db.client.query('SELECT checkpoint FROM "LanClinicScope" WHERE id = $1', [actual.id])).rows[0].checkpoint, "1");
    assert.equal((await db.client.query('SELECT count(*) FROM "LanCloudCheckpoint"')).rows[0].count, "1");
    await assert.rejects(insert(db.client, "LanCloudCheckpoint", { ...checkpoint, id: randomUUID(), intentId: randomUUID(), previousSequence: "3", sequence: "4" }));
    await assert.rejects(db.client.query('DELETE FROM "LanCloudCheckpoint" WHERE id = $1', [checkpoint.id]));
    await assert.rejects(db.client.query(await readFile(new URL("../../prisma/migrations/20261021100000_lan_cloud_authority/rollback.sql", import.meta.url), "utf8")));
    await db.client.query("ROLLBACK");
    assert.deepEqual(await oldEvidence(db.client), before);
  } finally { await db.close(); }
});

test("new migrations also apply to a fresh empty legacy schema", async () => {
  const db = await createLanTestDatabase();
  try {
    await installLegacySchema(db.client);
    await applyLanMigrations(db.client);
    assert.equal((await db.client.query('SELECT count(*) FROM "LanClinicScope"')).rows[0].count, "0");
    await db.client.query(await readFile(new URL("../../prisma/migrations/20261021100000_lan_cloud_authority/rollback.sql", import.meta.url), "utf8"));
  } finally { await db.close(); }
});
