import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { appendJournal, recordAcknowledgment } from "../../src/lan/journal.js";
import { createLocalTestDatabase, localFixture } from "./support/lan-local-database.js";

test("domain write and journal commit together; retries, crashes, concurrency and expiry preserve evidence", async () => {
  const db = await createLocalTestDatabase();
  try {
    const f = await localFixture(db.client);
    const grant = await db.prisma.localGrant.findUnique({ where: { id: f.grantId } });
    await db.client.query('CREATE TABLE "JournalTestValue" (id uuid PRIMARY KEY)');
    const input = { id: randomUUID(), scopeId: f.scopeId, epoch: 1n, grantId: f.grantId,
      userId: grant.userId, deviceId: grant.deviceId, kind: "SYNTHETIC", payloadHash: "a".repeat(64),
      encryptedPayload: Buffer.alloc(28), keyId: "synthetic-key", capturedAt: f.preparedAt };
    const mutation = (tx, id) => tx.$executeRaw`INSERT INTO "JournalTestValue" VALUES (${id}::uuid)`;
    await assert.rejects(appendJournal(db.prisma, input, async (tx, id) => { await mutation(tx, id); throw new Error("before commit"); }));
    await assert.rejects(appendJournal(db.prisma, input, async (tx, id) => {
      await mutation(tx, id);
      await tx.$queryRaw`SELECT pg_terminate_backend(pg_backend_pid())`;
    }));
    assert.equal((await db.client.query('SELECT count(*) FROM "JournalTestValue"')).rows[0].count, "0");
    assert.equal(await db.prisma.localOperation.count(), 0);
    assert.equal((await db.prisma.localScope.findUnique({ where: { id_epoch: { id: f.scopeId, epoch: 1n } } })).journalSequence, 0n);
    const saved = await appendJournal(db.prisma, input, mutation); // Simulate lost HTTP acknowledgment after commit.
    await db.prisma.$disconnect();
    const retry = await appendJournal(db.prisma, input, () => { throw new Error("must not run twice"); });
    assert.equal(saved.id, retry.id);
    await assert.rejects(appendJournal(db.prisma, { ...input, payloadHash: "b".repeat(64) }, mutation));
    await assert.rejects(appendJournal(db.prisma, { ...input, kind: "DIFFERENT" }, mutation));
    await assert.rejects(appendJournal(db.prisma, { ...input, deviceId: randomUUID() }, mutation));
    await Promise.all(Array.from({ length: 6 }, () => appendJournal(db.prisma, { ...input, id: randomUUID(), dependsOn: [saved.id] }, mutation)));
    assert.equal((await db.client.query('SELECT count(*) FROM "JournalTestValue"')).rows[0].count, "7");
    assert.equal((await db.prisma.localScope.findUnique({ where: { id_epoch: { id: f.scopeId, epoch: 1n } } })).journalSequence, 7n);
    const acknowledgment = { operationId: saved.id, receiptId: randomUUID(), payloadHash: input.payloadHash, state: "RECEIVED" };
    assert.equal((await recordAcknowledgment(db.prisma, acknowledgment)).state, "RECEIVED");
    assert.equal((await recordAcknowledgment(db.prisma, { ...acknowledgment, state: "APPLIED" })).state, "APPLIED");
    assert.equal((await recordAcknowledgment(db.prisma, acknowledgment)).state, "APPLIED");
    await assert.rejects(recordAcknowledgment(db.prisma, { ...acknowledgment, receiptId: randomUUID() }));
    await assert.rejects(recordAcknowledgment(db.prisma, { ...acknowledgment, state: "RESOLVED" }));
    await assert.rejects(appendJournal(db.prisma, { ...input, id: randomUUID() }, mutation, () => f.expiresAt));
    assert.equal((await appendJournal(db.prisma, input, mutation, () => f.expiresAt)).id, saved.id);
    assert.equal(await db.prisma.localOperation.count(), 7);
  } finally { await db.close(); }
});

test("a lock wait past preparation expiry cannot authorize a new domain save", async () => {
  const db = await createLocalTestDatabase();
  try {
    const f = await localFixture(db.client);
    const grant = await db.prisma.localGrant.findUnique({ where: { id: f.grantId } });
    const input = { id: randomUUID(), scopeId: f.scopeId, epoch: 1n, grantId: f.grantId,
      userId: grant.userId, deviceId: grant.deviceId, kind: "SYNTHETIC", payloadHash: "a".repeat(64),
      encryptedPayload: Buffer.alloc(28), keyId: "synthetic-key", capturedAt: f.preparedAt };
    await db.client.query("BEGIN");
    await db.client.query('SELECT id FROM "LocalScope" WHERE id = $1 FOR UPDATE', [f.scopeId]);
    let currentTime = f.preparedAt, mutated = false;
    const attempted = appendJournal(db.prisma, input, () => { mutated = true; }, () => currentTime);
    const refused = assert.rejects(attempted, /outside prepared authority/);
    currentTime = f.expiresAt;
    await db.client.query("COMMIT");
    await refused;
    assert.equal(mutated, false);
    assert.equal(await db.prisma.localOperation.count(), 0);
  } finally { await db.client.query("ROLLBACK"); await db.close(); }
});
