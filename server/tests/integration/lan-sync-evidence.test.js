import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createLanTestDatabase, installLegacySchema, applyLanMigrations } from "./support/lan-test-database.js";
import { insert, legacyFixture, oldEvidence } from "./support/lan-fixtures.js";

test("cloud receipts retain late capture separately from application, review and canonical mapping", async () => {
  const db = await createLanTestDatabase();
  try {
    await installLegacySchema(db.client);
    const ids = await legacyFixture(db.client), before = await oldEvidence(db.client);
    await applyLanMigrations(db.client);
    const serverId = randomUUID(), scopeId = randomUUID(), preparationId = randomUUID();
    await insert(db.client, "LanServer", { id: serverId, installationId: randomUUID(), publicKeyId: serverId, publicKey: {} });
    await insert(db.client, "LanClinicScope", { id: scopeId, serverId, doctorId: ids.doctor, clinicDate: "2026-10-21" });
    await insert(db.client, "LanPreparation", { id: preparationId, scopeId, serverId, epoch: "1", userId: ids.user,
      deviceId: randomUUID(), roleCode: "DOCTOR", manifestHash: "a".repeat(64), checkpoint: "0",
      preparedAt: "2026-10-21T02:00:00Z", expiresAt: "2026-10-21T04:00:00Z" });
    await db.client.query('UPDATE "LanClinicScope" SET epoch = 2 WHERE id = $1', [scopeId]);
    const receipt = { id: randomUUID(), operationId: randomUUID(), preparationId, scopeId, serverId, epoch: "1", sequence: "1",
      payloadHash: "a".repeat(64), encryptedEnvelope: Buffer.alloc(28), keyId: "synthetic-key",
      capturedAt: "2026-10-21T03:00:00Z", receivedAt: "2026-10-23T03:00:00Z" };
    await insert(db.client, "LanOperationReceipt", receipt); // Retain valid old capture after expiry/epoch handover.
    await assert.rejects(insert(db.client, "LanOperationReceipt", { ...receipt, id: randomUUID(), payloadHash: "b".repeat(64) }));
    for (const changed of [{ epoch: "2" }, { protocolVersion: 2 },
      { capturedAt: "2026-10-21T04:00:00Z" }, { serverId: randomUUID() }, { encryptedEnvelope: Buffer.alloc(1048577) }]) {
      await assert.rejects(insert(db.client, "LanOperationReceipt", { ...receipt, id: randomUUID(), operationId: randomUUID(), sequence: "2", ...changed }));
    }
    await assert.rejects(db.client.query('DELETE FROM "LanOperationReceipt" WHERE id = $1', [receipt.id]));
    await insert(db.client, "LanApplicationWork", { receiptId: receipt.id });
    assert.equal((await db.client.query('SELECT state FROM "LanApplicationWork"')).rows[0].state, "RECEIVED");
    await assert.rejects(db.client.query('UPDATE "LanApplicationWork" SET attempts = 21'));
    await db.client.query('UPDATE "LanApplicationWork" SET state = \'REVIEW\', attempts = 1');
    await assert.rejects(db.client.query('UPDATE "LanApplicationWork" SET state = \'RECEIVED\''));
    const review = { id: randomUUID(), receiptId: receipt.id, actorUserId: ids.user, decisionCode: "SYNTHETIC_REVIEW", evidenceHash: "b".repeat(64) };
    await insert(db.client, "LanReviewOutcome", review);
    await assert.rejects(db.client.query('DELETE FROM "LanReviewOutcome" WHERE id = $1', [review.id]));
    const mapping = { receiptId: receipt.id, entityType: "Synthetic", canonicalId: randomUUID() };
    await insert(db.client, "LanApplicationMapping", mapping);
    await assert.rejects(insert(db.client, "LanApplicationMapping", { ...mapping, canonicalId: randomUUID() }));
    await db.client.query('UPDATE "LanApplicationWork" SET state = \'APPLIED\'');
    await assert.rejects(db.client.query('UPDATE "LanApplicationWork" SET state = \'REVIEW\''));
    assert.deepEqual(await oldEvidence(db.client), before);
  } finally { await db.close(); }
});
