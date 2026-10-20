import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { withOfflineTestDatabase } from "./support/offline-test-database.js";
import { seedOfflineAuthority, seedOfflineClinic, snapshotOfflineOnlineData as existingSnapshot } from "./support/offline-authority-fixtures.js";

test("offline authority migration preserves existing data and guards contraction", async (t) => {
  await withOfflineTestDatabase(async ({ database, sql, migrationSql, captureMigrationSql, rollback, verifySchema }) => {
    const clinic = await seedOfflineClinic(database);
    const before = await existingSnapshot(sql);
    await sql.query(migrationSql);
    await t.test("upgrade leaves patient, clinical, queue, cash, pricing and MFA data unchanged", async () => {
      assert.deepEqual(await existingSnapshot(sql), before);
      assert.equal((await database.paymentRecord.findUniqueOrThrow({ where: { id: clinic.payment.id } })).amountPaid.toFixed(2), "700.00");
    });
    await t.test("unused authority tables can roll back and reapply without data loss", async () => {
      await sql.query('CREATE TABLE "FutureOfflineReceipt" ("grantId" uuid REFERENCES "OfflineAccessGrant"("id"))');
      await assert.rejects(rollback(), { code: "2BP01" });
      await sql.query('DROP TABLE "FutureOfflineReceipt"');
      await rollback();
      assert.equal((await sql.query("SELECT to_regclass('\"OfflineDevice\"') AS name")).rows[0].name, null);
      assert.deepEqual(await existingSnapshot(sql), before);
      await sql.query(migrationSql);
      assert.deepEqual(await existingSnapshot(sql), before);
    });
    const authority = await seedOfflineAuthority(database, clinic);
    await t.test("authority instants survive the adapter and SQL without a hospital timezone shift", async () => {
      const raw = (await sql.query(`SELECT "issuedAt" AT TIME ZONE 'UTC' AS issued,
        "activatedAt" AT TIME ZONE 'UTC' AS activated, "expiresAt" AT TIME ZONE 'UTC' AS expires
        FROM "OfflineAccessGrant" WHERE id = $1`, [authority.grant.id])).rows[0];
      assert.equal(raw.issued.toISOString(), authority.grant.issuedAt.toISOString());
      assert.equal(raw.activated.toISOString(), authority.grant.activatedAt.toISOString());
      assert.equal(raw.expires.toISOString(), authority.grant.expiresAt.toISOString());
      const device = await database.offlineDevice.create({ data: {
        installationId: randomUUID(), ownerUserId: clinic.secretary.id, publicKeyId: randomUUID(),
        publicKey: authority.device.publicKey,
      } });
      const stored = (await sql.query(`SELECT "createdAt" AT TIME ZONE 'UTC' AS created
        FROM "OfflineDevice" WHERE id=$1`, [device.id])).rows[0];
      assert.equal(stored.created.toISOString(), device.createdAt.toISOString());
      assert.ok(Math.abs(stored.created.getTime() - Date.now()) < 5000, "UTC default must record the actual server instant.");
    });
    await t.test("composite foreign keys reject owner, device, vault and clinic mismatches", async () => {
      const clone = (patch) => ({ ...authority.grant, id: randomUUID(), preparationId: randomUUID(), ...patch });
      for (const patch of [{ ownerUserId: clinic.secretary2.id }, { vaultId: randomUUID() },
        { deviceId: randomUUID() }, { recoveryEnvelopeId: randomUUID() }, { queueSessionId: randomUUID() }]) {
        await assert.rejects(database.offlineAccessGrant.create({ data: clone(patch) }), { code: "P2003" });
      }
      await assert.rejects(database.offlineDevice.create({ data: {
        ...authority.device, id: randomUUID(),
      } }), { code: "P2002" });
    });
    await t.test("database rejects invalid windows, unsupported roles/actions and private key material", async () => {
      const invalidGrants = [
        { expiresAt: new Date("2026-10-19T13:00:00Z") }, { expiresAt: authority.grant.issuedAt },
        { clinicDate: new Date("2026-10-20T00:00:00Z") }, { roleCode: "ADMIN" },
        { allowedActionKinds: ["diagnosis.draft"] }, { allowedActionKinds: [] },
      ];
      for (const patch of invalidGrants) {
        await assert.rejects(database.offlineAccessGrant.create({ data: {
          ...authority.grant, id: randomUUID(), preparationId: randomUUID(), ...patch,
        } }));
      }
      await assert.rejects(sql.query('UPDATE "OfflineDevice" SET "publicKey" = $1 WHERE "id" = $2', [
        { ...authority.device.publicKey, d: "forbidden-private-key" }, authority.device.id,
      ]), { code: "23514" });
      await assert.rejects(database.offlineDevice.create({ data: {
        ...authority.device, id: randomUUID(), installationId: randomUUID(),
        publicKey: { ...authority.device.publicKey, d: "forbidden-private-key" },
      } }));
    });
    await t.test("identity, manifest and encrypted recovery evidence cannot be overwritten", async () => {
      for (const [query, id] of [
        ['UPDATE "OfflineDevice" SET "publicKeyId" = \'changed\' WHERE "id" = $1', authority.device.id],
        ['UPDATE "OfflineAccessGrant" SET "scope" = \'{}\' WHERE "id" = $1', authority.grant.id],
        ['UPDATE "OfflineVaultRecoveryEnvelope" SET "encryptedKeyEnvelope" = repeat(\'x\', 100) WHERE "id" = $1', authority.recovery.id],
      ]) await assert.rejects(sql.query(query, [id]), { code: "23514" });
      await assert.rejects(database.offlineDevice.delete({ where: { id: authority.device.id } }), { code: "P2003" });
      await assert.rejects(database.offlineVaultRecoveryEnvelope.delete({ where: { id: authority.recovery.id } }), { code: "P2003" });
      const staff = await seedOfflineAuthority(database, clinic, { ownerUserId: clinic.users.OPD_STAFF.id,
        grant: { roleCode: "OPD_STAFF", doctorId: null, queueSessionId: null, allowedActionKinds: ["patient.registration"] } });
      await assert.rejects(database.user.delete({ where: { id: staff.device.ownerUserId } }), { code: "P2003" });
    });
    await t.test("rollback refuses recovery/provenance rows even without applied work", async () => {
      await assert.rejects(rollback(), /preserve recovery\/drain support/);
      assert.equal(await database.offlineVaultRecoveryEnvelope.count(), 2);
      assert.equal(await database.offlineAccessGrant.count(), 2);
      assert.deepEqual(await existingSnapshot(sql), before);
    });
    await t.test("authority remains compatible with the cumulative capture schema", async () => {
      await sql.query(captureMigrationSql);
      await verifySchema();
      assert.deepEqual(await existingSnapshot(sql), before);
    });
  }, { applyAuthority: false });
});
