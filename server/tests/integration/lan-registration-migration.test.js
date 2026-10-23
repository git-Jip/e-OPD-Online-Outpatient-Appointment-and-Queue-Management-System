import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createLanTestDatabase, installLegacySchema, applyLanMigrations, lanMigrations } from "./support/lan-test-database.js";
import { insert, legacyFixture, oldEvidence } from "./support/lan-fixtures.js";

test("registration application migration preserves preexisting encrypted receipts and legacy records", async () => {
  const db = await createLanTestDatabase();
  try {
    await installLegacySchema(db.client); const ids = await legacyFixture(db.client), before = await oldEvidence(db.client);
    const migration = "20261022020000_lan_registration_application";
    await applyLanMigrations(db.client, lanMigrations.filter(name => name < migration));
    const serverId = randomUUID(), scopeId = randomUUID(), preparationId = randomUUID(), receiptId = randomUUID();
    await insert(db.client, "LanServer", { id: serverId, installationId: randomUUID(), publicKeyId: serverId, publicKey: {} });
    await insert(db.client, "LanClinicScope", { id: scopeId, serverId, doctorId: ids.doctor, clinicDate: "2026-10-21" });
    await insert(db.client, "LanPreparation", { id: preparationId, scopeId, serverId, epoch: "1", userId: ids.user, deviceId: randomUUID(), roleCode: "DOCTOR",
      manifestHash: "a".repeat(64), checkpoint: "0", preparedAt: "2026-10-21T01:00:00Z", expiresAt: "2026-10-21T04:00:00Z" });
    await insert(db.client, "LanOperationReceipt", { id: receiptId, operationId: randomUUID(), preparationId, scopeId, serverId, epoch: "1", sequence: "1",
      payloadHash: "b".repeat(64), encryptedEnvelope: Buffer.alloc(28, 7), keyId: "synthetic", capturedAt: "2026-10-21T02:00:00Z", receivedAt: "2026-10-21T03:00:00Z" });
    const original = (await db.client.query('SELECT * FROM "LanOperationReceipt" WHERE id=$1', [receiptId])).rows[0];
    await applyLanMigrations(db.client, [migration]);
    const { kind, ...retained } = (await db.client.query('SELECT * FROM "LanOperationReceipt" WHERE id=$1', [receiptId])).rows[0];
    assert.equal(kind, null); assert.deepEqual(retained, original); assert.deepEqual(await oldEvidence(db.client), before);
    await assert.rejects(insert(db.client, "LanEpochSeal", { scopeId, serverId, epoch: "1", checkpoint: "0", journalSequence: "1", sealHash: "c".repeat(64), signedEvidence: {} }), error => error.code === "23514");
  } finally { await db.close(); }
});
