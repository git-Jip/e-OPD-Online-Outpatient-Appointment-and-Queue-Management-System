import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { createLocalTestDatabase } from "./support/lan-local-database.js";
import { accessFixture, testSigner } from "./support/lan-access-fixtures.js";
import { insert } from "./support/lan-fixtures.js";
import { createCloudAuthority } from "../../src/clinic-outage/authority.js";
import { bindIntent, signedControl } from "../../src/clinic-outage/authorityProtocol.js";
import { createLocalInvalidation } from "../../src/lan/authority/invalidation.js";

const payloadHash = "a".repeat(64), changedHash = "b".repeat(64);
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function fixture() {
  const cloud = await createCloudTestDatabase();
  let local;
  try {
    local = await createLocalTestDatabase();
    const at = Date.now(), f = await accessFixture(cloud, at), bootId = randomUUID();
    await cloud.client.query('UPDATE "LanClinicScope" SET state=\'CLOUD\' WHERE id=$1', [f.scopeId]);
    await insert(cloud.client, "LanScopeFence", { scopeId: f.scopeId, serverId: f.serverId, epoch: "1" });
    const scope = await cloud.prisma.lanClinicScope.findUnique({ where: { id: f.scopeId } });
    await insert(local.client, "LocalScope", { id: f.scopeId, epoch: "1", serverId: f.serverId, doctorId: f.ids.doctor,
      clinicDate: scope.clinicDate.toISOString().slice(0, 10), state: "READY", manifestHash: payloadHash,
      keyId: "synthetic-test-storage", preparedAt: new Date(at - 1000),
      expiresAt: new Date(Math.min(at + 3600000, +new Date(`${scope.clinicDate.toISOString().slice(0, 10)}T23:59:59.999+08:00`))) });
    const buildSnapshot = async () => { throw new Error("No active preparation belongs in protocol fixture."); };
    buildSnapshot.load = buildSnapshot;
    const authority = createCloudAuthority({ database: cloud.prisma, signer: f.signer, buildSnapshot, now: () => at });
    const invalidate = createLocalInvalidation({ database: local.prisma, identity: { id: f.serverId, origin: "https://clinic.test", signer: f.appliance },
      cloudKeys: new Map([[f.signer.keyId, f.signer]]), clock: { now: () => ({ earliest: at, latest: at }) }, bootId });
    const request = { scopeId: f.scopeId, intentId: randomUUID() };
    const scopeWhere = { id_epoch: { id: f.scopeId, epoch: 1n } };
    const ackFor = message => signedControl({ kind: "BLOCKED_ACK", issuer: f.serverId, audience: "eopd-cloud", ...bindIntent(message.payload) }, f.appliance, at);
    return { cloud, local, f, at, bootId, authority, invalidate, request, scopeWhere, ackFor,
      close: async () => { await local.close(); await cloud.close(); } };
  } catch (error) { await local?.close(); await cloud.close(); throw error; }
}

test("signed invalidation is durable before acknowledgment; exact claimed mutation and terminal checkpoint commit together", async () => {
  const x = await fixture();
  try {
    const [first, replay] = await Promise.all([x.authority.reserve([x.request], payloadHash), x.authority.reserve([x.request], payloadHash)]);
    assert.equal(first[0].id, replay[0].id);
    assert.equal(await x.cloud.prisma.lanWriteIntent.count(), 1);
    assert.equal((await x.cloud.prisma.lanScopeFence.findUnique({ where: { scopeId: x.f.scopeId } })).controlSequence, 1n);
    await assert.rejects(x.authority.reserve([x.request], changedHash), /Intent identity changed/);
    const message = await x.authority.intentMessage(x.request.intentId);
    const [ack, repeatedAck] = await Promise.all([x.invalidate(message), x.invalidate(message)]);
    assert.deepEqual(ack.payload, repeatedAck.payload);
    assert.equal((await x.local.prisma.localScope.findUnique({ where: x.scopeWhere })).state, "BLOCKED");
    assert.equal(await x.local.prisma.localBlockedIntent.count(), 1);
    const blocked = await x.local.prisma.localBlockedIntent.findUnique({ where: { id: x.request.intentId } });
    assert.deepEqual(blocked.acknowledgment.payload, ack.payload);
    assert.equal((await x.local.prisma.localAuthority.findUnique({ where: { scopeId_epoch: { scopeId: x.f.scopeId, epoch: 1n } } })).pendingIntentId, x.request.intentId);
    await Promise.all([x.authority.acknowledge(x.request.intentId, ack), x.authority.acknowledge(x.request.intentId, ack)]);
    await x.cloud.prisma.$transaction(async tx => {
      await x.authority.claim(tx, [x.request.intentId]);
      await tx.patient.update({ where: { id: x.f.ids.patient }, data: { firstName: "Committed synthetic patient" } });
      const [checkpoint] = await x.authority.complete(tx, [x.request.intentId]);
      assert.equal(checkpoint.previousSequence, 0n); assert.equal(checkpoint.sequence, 1n); assert.equal(checkpoint.committed, true);
    }, { isolationLevel: "RepeatableRead" });
    const row = await x.cloud.prisma.lanWriteIntent.findUnique({ where: { id: x.request.intentId } });
    assert.equal(row.state, "COMMITTED"); assert.ok(row.ownerXid);
    assert.equal((await x.cloud.prisma.patient.findUnique({ where: { id: x.f.ids.patient } })).firstName, "Committed synthetic patient");
    assert.equal((await x.cloud.prisma.lanClinicScope.findUnique({ where: { id: x.f.scopeId } })).checkpoint, 1n);
    assert.equal((await x.authority.recoverAbort(row.id)).state, "COMMITTED");
    await assert.rejects(x.authority.acknowledge(row.id, ack));
    await assert.rejects(x.cloud.prisma.$transaction(tx => x.authority.claim(tx, [row.id])));
    assert.equal((await x.local.prisma.localScope.findUnique({ where: x.scopeWhere })).checkpoint, 0n); // No fabricated feed acknowledgment.
  } finally { await x.close(); }
});

test("wrong signatures, identity substitutions, local ownership and absent block acknowledgment deny cloud admission", async () => {
  const x = await fixture();
  try {
    await x.authority.reserve([x.request], payloadHash);
    const message = await x.authority.intentMessage(x.request.intentId), otherSigner = testSigner("wrong-cloud-key", x.at);
    await assert.rejects(x.cloud.prisma.$transaction(tx => x.authority.claim(tx, [x.request.intentId])), /Write authority changed/);
    await assert.rejects(x.invalidate({ ...message, signature: `${message.signature[0] === "A" ? "B" : "A"}${message.signature.slice(1)}` }));
    await assert.rejects(x.invalidate(signedControl(message.payload, otherSigner, x.at)));
    for (const change of [{ scopeId: randomUUID() }, { doctorId: randomUUID() }, { epoch: "2" }, { serverId: randomUUID() },
      { checkpoint: "1" }, { controlSequence: "2" }, { payloadHash: changedHash, intentId: randomUUID(), controlSequence: "2" }]) {
      await assert.rejects(x.invalidate(signedControl({ ...message.payload, ...change }, x.f.signer, x.at)));
    }
    assert.equal(await x.local.prisma.localBlockedIntent.count(), 0);
    await x.local.prisma.localScope.update({ where: x.scopeWhere, data: { state: "LOCAL" } });
    await assert.rejects(x.invalidate(message), /Local ownership/);
    await x.local.prisma.localScope.update({ where: x.scopeWhere, data: { state: "READY" } });
    const ack = await x.invalidate(message);
    await assert.rejects(x.authority.acknowledge(x.request.intentId, signedControl({ ...ack.payload, scopeId: randomUUID() }, x.f.appliance, x.at)));
    await assert.rejects(x.authority.acknowledge(x.request.intentId, signedControl(ack.payload, testSigner("wrong-appliance-key", x.at), x.at)));
    await x.authority.acknowledge(x.request.intentId, ack);
    await assert.rejects(x.invalidate(signedControl({ ...message.payload, payloadHash: changedHash }, x.f.signer, x.at)), /Stale process/);
    assert.equal(await x.local.prisma.localBlockedIntent.count(), 1);
  } finally { await x.close(); }
});

test("reserved and acknowledged intents abort permanently with unchanged checkpoint and reject late acknowledgment/claim", async () => {
  for (const acknowledged of [false, true]) {
    const x = await fixture();
    try {
      await x.authority.reserve([x.request], payloadHash);
      const message = await x.authority.intentMessage(x.request.intentId), ack = x.ackFor(message);
      if (acknowledged) await x.authority.acknowledge(x.request.intentId, await x.invalidate(message));
      assert.equal((await x.authority.recoverAbort(x.request.intentId)).state, "ABORTED");
      assert.equal((await x.authority.recoverAbort(x.request.intentId)).state, "ABORTED");
      const checkpoint = await x.cloud.prisma.lanCloudCheckpoint.findFirst();
      assert.equal(checkpoint.committed, false); assert.equal(checkpoint.previousSequence, 0n); assert.equal(checkpoint.sequence, 0n);
      await assert.rejects(x.authority.acknowledge(x.request.intentId, ack));
      await assert.rejects(x.cloud.prisma.$transaction(tx => x.authority.claim(tx, [x.request.intentId])));
      assert.equal(await x.cloud.prisma.lanCloudCheckpoint.count(), 1);
    } finally { await x.close(); }
  }
});

test("abort waits for owning transaction and preserves its committed outcome instead of reclassifying it", async () => {
  const x = await fixture(), claimed = deferred(), release = deferred();
  let writing, aborting;
  try {
    await x.authority.reserve([x.request], payloadHash);
    await x.authority.acknowledge(x.request.intentId, await x.invalidate(await x.authority.intentMessage(x.request.intentId)));
    writing = x.cloud.prisma.$transaction(async tx => {
      await x.authority.claim(tx, [x.request.intentId]);
      await tx.patient.update({ where: { id: x.f.ids.patient }, data: { firstName: "Drained synthetic transaction" } });
      claimed.resolve(); await release.promise;
      return x.authority.complete(tx, [x.request.intentId]);
    }, { isolationLevel: "RepeatableRead", timeout: 10000 });
    await Promise.race([claimed.promise, writing.then(() => { throw new Error("Writer did not reach admission."); })]);
    let finished = false;
    aborting = x.authority.recoverAbort(x.request.intentId).then(row => { finished = true; return row; });
    let observedWaiting = false;
    for (let attempt = 0; attempt < 50; attempt++) {
      const { rows } = await x.cloud.client.query(`SELECT 1 FROM pg_stat_activity WHERE datname=current_database()
        AND wait_event_type='Lock' AND query LIKE '%LanClinicScope%' AND pid<>pg_backend_pid()`);
      if (rows.length) { observedWaiting = true; break; }
      await delay(10);
    }
    assert.equal(observedWaiting, true, "Recovery must wait for the actual transaction lock, not a timeout lease.");
    assert.equal(finished, false); release.resolve(); await writing;
    assert.equal((await aborting).state, "COMMITTED");
    assert.equal((await x.cloud.prisma.lanCloudCheckpoint.findFirst()).committed, true);
    assert.equal((await x.cloud.prisma.patient.findUnique({ where: { id: x.f.ids.patient } })).firstName, "Drained synthetic transaction");
  } finally { release.resolve(); await Promise.allSettled([writing, aborting].filter(Boolean)); await x.close(); }
});

test("database refuses forged ownership and missing terminal checkpoint; failed domain transaction retains no mutation", async () => {
  const x = await fixture();
  try {
    await x.authority.reserve([x.request], payloadHash);
    await assert.rejects(x.cloud.prisma.lanWriteIntent.update({ where: { id: x.request.intentId }, data: { state: "COMMITTED", terminalAt: new Date(x.at) } }));
    await x.authority.acknowledge(x.request.intentId, await x.invalidate(await x.authority.intentMessage(x.request.intentId)));
    const before = await x.cloud.prisma.patient.findUnique({ where: { id: x.f.ids.patient } });
    await assert.rejects(x.cloud.client.query('UPDATE "LanWriteIntent" SET "ownerXid"=\'0\' WHERE id=$1', [x.request.intentId]));
    await assert.rejects(x.cloud.prisma.$transaction(async tx => {
      await x.authority.claim(tx, [x.request.intentId]);
      await tx.patient.update({ where: { id: before.id }, data: { firstName: "Must roll back" } });
    }, { isolationLevel: "RepeatableRead" }));
    assert.equal((await x.cloud.prisma.patient.findUnique({ where: { id: before.id } })).firstName, before.firstName);
    assert.equal((await x.cloud.prisma.lanWriteIntent.findUnique({ where: { id: x.request.intentId } })).ownerXid, null);
    assert.equal(await x.cloud.prisma.lanCloudCheckpoint.count(), 0);
    await assert.rejects(x.cloud.client.query('DELETE FROM "LanScopeFence" WHERE "scopeId"=$1', [x.f.scopeId]));
    await assert.rejects(x.cloud.client.query('UPDATE "LanScopeFence" SET "controlSequence"=0 WHERE "scopeId"=$1', [x.f.scopeId]));
    assert.equal((await x.authority.recoverAbort(x.request.intentId)).state, "ABORTED");
    await assert.rejects(x.cloud.client.query('DELETE FROM "LanWriteIntent" WHERE id=$1', [x.request.intentId]));
    await assert.rejects(x.local.client.query('DELETE FROM "LocalBlockedIntent" WHERE id=$1', [x.request.intentId]));
  } finally { await x.close(); }
});
