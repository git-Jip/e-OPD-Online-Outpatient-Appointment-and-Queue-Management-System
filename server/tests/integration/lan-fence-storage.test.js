import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { createLocalTestDatabase, localFixture } from "./support/lan-local-database.js";
import { accessFixture } from "./support/lan-access-fixtures.js";
import { oldEvidence } from "./support/lan-fixtures.js";

test("intent storage reserves one current scope, requires exact atomic terminal evidence and retains old rows", async () => {
  const db = await createCloudTestDatabase();
  try {
    const f = await accessFixture(db), before = await oldEvidence(db.client);
    await db.prisma.lanScopeFence.create({ data: { scopeId: f.scopeId, serverId: f.serverId, epoch: 1n } });
    await db.prisma.lanClinicScope.update({ where: { id: f.scopeId }, data: { state: "CLOUD" } });
    const intent = { id: randomUUID(), scopeId: f.scopeId, serverId: f.serverId, epoch: 1n, controlSequence: 1n, checkpoint: 0n, payloadHash: "a".repeat(64) };
    const outcomes = await Promise.allSettled([db.prisma.lanWriteIntent.create({ data: intent }),
      db.prisma.lanWriteIntent.create({ data: { ...intent, id: randomUUID() } })]);
    assert.equal(outcomes.filter(result => result.status === "fulfilled").length, 1);
    const saved = await db.prisma.lanWriteIntent.findFirst();
    assert.equal((await db.prisma.lanScopeFence.findUnique({ where: { scopeId: f.scopeId } })).controlSequence, 1n);
    await assert.rejects(db.prisma.lanWriteIntent.update({ where: { id: saved.id }, data: { state: "ACKNOWLEDGED" } }));
    await db.prisma.lanWriteIntent.update({ where: { id: saved.id }, data: { state: "ACKNOWLEDGED", blockedAck: { synthetic: true } } });
    await assert.rejects(db.prisma.$transaction(async tx => {
      await tx.$executeRaw`UPDATE "LanWriteIntent" SET "ownerXid"=pg_current_xact_id()::text WHERE id=${saved.id}::uuid`;
    })); // A claimed transaction cannot commit without its terminal checkpoint.
    assert.equal((await db.prisma.lanWriteIntent.findUnique({ where: { id: saved.id } })).ownerXid, null);
    await db.prisma.$transaction(async tx => {
      await tx.$executeRaw`UPDATE "LanWriteIntent" SET "ownerXid"=pg_current_xact_id()::text WHERE id=${saved.id}::uuid`;
      await tx.lanCloudCheckpoint.create({ data: { scopeId: f.scopeId, serverId: f.serverId, epoch: 1n, intentId: saved.id,
        previousSequence: 0n, sequence: 1n, committed: true, payloadHash: saved.payloadHash } });
      await tx.lanWriteIntent.update({ where: { id: saved.id }, data: { state: "COMMITTED", terminalAt: new Date() } });
    });
    await assert.rejects(db.prisma.lanWriteIntent.update({ where: { id: saved.id }, data: { state: "RESERVED", terminalAt: null } }));
    await assert.rejects(db.prisma.lanWriteIntent.delete({ where: { id: saved.id } }));
    await assert.rejects(db.prisma.lanScopeFence.delete({ where: { scopeId: f.scopeId } }));
    await assert.rejects(db.prisma.lanWriteIntent.create({ data: { ...intent, id: randomUUID(), epoch: 2n, controlSequence: 2n } }));
    const aborting = await db.prisma.lanWriteIntent.create({ data: { ...intent, id: randomUUID(), controlSequence: 2n, checkpoint: 1n } });
    const abortCheckpoint = { scopeId: f.scopeId, serverId: f.serverId, epoch: 1n, intentId: aborting.id,
      previousSequence: 1n, sequence: 1n, committed: false, payloadHash: aborting.payloadHash };
    await assert.rejects(db.prisma.lanCloudCheckpoint.create({ data: abortCheckpoint }));
    assert.equal((await db.prisma.lanWriteIntent.findUnique({ where: { id: aborting.id } })).state, "RESERVED");
    await db.prisma.$transaction(async tx => {
      await tx.lanCloudCheckpoint.create({ data: abortCheckpoint });
      await tx.lanWriteIntent.update({ where: { id: aborting.id }, data: { state: "ABORTED", terminalAt: new Date() } });
    });
    await assert.rejects(db.prisma.lanWriteIntent.update({ where: { id: aborting.id }, data: { state: "ACKNOWLEDGED", blockedAck: { late: true }, terminalAt: null } }));
    assert.deepEqual(await oldEvidence(db.client), before);
  } finally { await db.close(); }
});

test("local authority and blocked receipts retain epochs and sealed/pending evidence", async () => {
  const db = await createLocalTestDatabase();
  try {
    const f = await localFixture(db.client), where = { scopeId_epoch: { scopeId: f.scopeId, epoch: 1n } };
    await db.prisma.localAuthority.create({ data: { scopeId: f.scopeId, epoch: 1n } });
    const receipt = { id: randomUUID(), scopeId: f.scopeId, epoch: 1n, controlSequence: 1n, checkpoint: 0n,
      payloadHash: "a".repeat(64), request: { synthetic: true }, acknowledgment: { synthetic: true }, receivedAt: new Date() };
    await db.prisma.localBlockedIntent.create({ data: receipt });
    await db.prisma.localAuthority.update({ where, data: { controlSequence: 1n, pendingIntentId: receipt.id, sealedSequence: 0n } });
    await assert.rejects(db.prisma.localAuthority.update({ where, data: { controlSequence: 0n } }));
    await assert.rejects(db.prisma.localAuthority.update({ where, data: { sealedSequence: null } }));
    await assert.rejects(db.prisma.localAuthority.delete({ where }));
    await assert.rejects(db.prisma.localBlockedIntent.delete({ where: { id: receipt.id } }));
    assert.equal(await db.prisma.localGrant.count(), 1); assert.equal(await db.prisma.localOperation.count(), 0);
  } finally { await db.close(); }
});
