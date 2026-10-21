import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createQueueFixture } from "./support/lan-queue-fixture.js";
import { syncFixture } from "./support/lan-sync-fixture.js";
import { createCloudHandover } from "../../src/clinic-outage/handover.js";
import { createLocalHandover } from "../../src/lan/authority/handover.js";
import { createCloudApplication } from "../../src/clinic-outage/application/coordinator.js";
import { createCloudAuthority } from "../../src/clinic-outage/authority.js";
import { createSnapshotProvider } from "../../src/clinic-outage/snapshotProvider.js";
import { createLocalInvalidation } from "../../src/lan/authority/invalidation.js";
import { writerBarrier } from "../../src/clinic-outage/barrier.js";
import { hash, canonical } from "../../src/lan/security/envelopes.js";
import { createReconciliation } from "../../src/clinic-outage/reconciliation/service.js";

async function fixture() {
  const x = await createQueueFixture();
  const command = { action: "ARRIVE", operationId: randomUUID(), expectedRevision: (await x.snapshot()).revision, appointmentId: x.arrivalIds[0] };
  await x.command("secretary", command); x.cloudOnline(true); await x.tick();
  const f = syncFixture(x), storage = { ...f.storage, keys: new Map([...f.storage.keys, ...x.queueOptions.storage.keys]) };
  await f.service.submit(f.request(await f.rows()));
  const cloud = createCloudHandover({ database: x.cloud.prisma, signer: x.f.signer, storage, coverageHash: x.queueOptions.coverageHash,
    qualify: async () => x.queueOptions.coverageHash, now: () => x.at });
  const exchange = (path, input) => cloud[path.split("/").at(-1)](input);
  const local = createLocalHandover({ ...x.queueOptions, exchange, wall: () => x.at });
  return { x, f, storage, cloud, exchange, local, command, apply: createCloudApplication({ database: x.cloud.prisma, storage }) };
}

test("handover requires final outcomes, seals the old epoch and permits only acknowledged writes in the new epoch", async () => {
  const f = await fixture(), { x } = f;
  try {
    await f.local.advance(x.expected); assert.equal(await x.cloud.prisma.lanHandover.count(), 0);
    await f.apply(x.expected);
    const official = await x.cloud.prisma.appointment.findUniqueOrThrow({ where: { id: x.arrivalIds[0] } });
    const review = createReconciliation({ database: x.cloud.prisma, storage: f.storage, now: () => x.at });
    const actor = { userId: x.actors.secretary.userId, clerkSessionId: x.actors.secretary.clerkSessionId };
    // The disposable migration owner deliberately bypasses a row guard to
    // prove that an out-of-band change is detected again before handover.
    await x.cloud.client.query('ALTER TABLE "Appointment" DISABLE TRIGGER "LanFence_row"');
    try { await x.cloud.client.query('UPDATE "Appointment" SET "reasonForVisit"=$1 WHERE id=$2', ["Synthetic out-of-band change", official.id]); }
    finally { await x.cloud.client.query('ALTER TABLE "Appointment" ENABLE TRIGGER "LanFence_row"'); }
    const invalid = await review.summary(actor, x.expected); assert.equal(invalid.ready, false); assert.equal(invalid.integrityErrors, 1);
    await f.local.advance(x.expected); assert.equal(await x.cloud.prisma.lanHandover.count(), 0);
    await x.cloud.client.query('ALTER TABLE "Appointment" DISABLE TRIGGER "LanFence_row"');
    try { await x.cloud.client.query('UPDATE "Appointment" SET "reasonForVisit"=$1 WHERE id=$2', [official.reasonForVisit, official.id]); }
    finally { await x.cloud.client.query('ALTER TABLE "Appointment" ENABLE TRIGGER "LanFence_row"'); }
    await f.local.advance(x.expected);
    const scope = await x.cloud.prisma.lanClinicScope.findUniqueOrThrow({ where: { id: x.expected.scopeId } });
    assert.equal(scope.state, "CLOUD"); assert.equal(scope.epoch, 2n); assert.equal(scope.checkpoint, 1n);
    assert.equal((await f.local.status(x.expected)).handoverComplete, true);
    assert.equal((await f.local.status({ ...x.expected, operationId: f.command.operationId, payloadHash: hash(canonical(f.command)) })).pendingOutcome, "COMMITTED");
    assert.equal((await f.local.status({ ...x.expected, operationId: randomUUID(), payloadHash: "a".repeat(64) })).pendingOutcome, "NOT_SAVED");
    assert.equal((await x.local.prisma.localScope.findUniqueOrThrow({ where: { id_epoch: { id: scope.id, epoch: 1n } } })).state, "SEALED");
    assert.equal((await x.local.prisma.localScope.findUniqueOrThrow({ where: { id_epoch: { id: scope.id, epoch: 2n } } })).state, "BLOCKED");
    await assert.rejects(x.command("secretary", { ...f.command, operationId: randomUUID(), expectedRevision: "1" }));
    await assert.rejects(x.cloud.prisma.appointment.update({ where: { id: x.arrivalIds[0] }, data: { reasonForVisit: "Unadmitted write" } }), /CLINIC_SCOPE_PAUSED/);
    const authority = createCloudAuthority({ database: x.cloud.prisma, signer: x.f.signer, buildSnapshot: createSnapshotProvider({ signer: x.f.signer, storage: f.storage }),
      globalGuard: writerBarrier, now: () => x.at });
    const id = randomUUID(); await authority.reserve([{ scopeId: scope.id, intentId: id }], "a".repeat(64));
    await authority.acknowledge(id, await createLocalInvalidation(x.queueOptions)(await authority.intentMessage(id)));
    await x.cloud.prisma.$transaction(async tx => {
      await authority.claim(tx, [id]); await tx.appointment.update({ where: { id: x.arrivalIds[0] }, data: { reasonForVisit: "Synthetic acknowledged online change" } });
      await authority.complete(tx, [id]);
    }, { isolationLevel: "RepeatableRead" });
    assert.equal((await x.cloud.prisma.lanClinicScope.findUniqueOrThrow({ where: { id: scope.id } })).checkpoint, 2n);
    assert.equal(await x.cloud.prisma.lanHandover.count(), 1);
  } finally { await x.close(); }
});

test("partitions, invalid offers and failed durable storage retain the sealed journal until exact handover recovery", async () => {
  const f = await fixture(), { x } = f;
  try {
    await f.apply(x.expected);
    const make = exchange => createLocalHandover({ ...x.queueOptions, exchange, wall: () => x.at });
    await assert.rejects(make(async () => { throw new Error("Synthetic before request"); }).advance(x.expected), /before request/);
    assert.equal((await x.cloud.prisma.lanClinicScope.findUniqueOrThrow({ where: { id: x.expected.scopeId } })).state, "RECONCILING");
    await assert.rejects(make(async (path, input) => { await f.exchange(path, input); throw new Error("Synthetic lost offer"); }).advance(x.expected), /lost offer/);
    assert.equal(await x.local.prisma.localHandover.count(), 0);
    await assert.rejects(make(async (path, input) => { const result = await f.exchange(path, input); return { ...result, signature: "invalid" }; }).advance(x.expected));
    assert.equal(await x.local.prisma.localHandover.count(), 0);
    const failing = x.local.prisma.$extends({ query: { localHandover: { create() { throw new Error("Synthetic disk failure"); } } } });
    await assert.rejects(createLocalHandover({ ...x.queueOptions, database: failing, exchange: f.exchange, wall: () => x.at }).advance(x.expected), /disk failure/);
    assert.equal(await x.local.prisma.localScope.count({ where: { epoch: 2n } }), 0);
    await assert.rejects(make((path, input) => { if (path === "handover/accept") throw new Error("Synthetic before accept"); return f.exchange(path, input); }).advance(x.expected), /before accept/);
    assert.equal((await f.local.status(x.expected)).state, "HANDOVER");
    assert.equal((await x.cloud.prisma.lanClinicScope.findUniqueOrThrow({ where: { id: x.expected.scopeId } })).state, "HANDOVER");
    await assert.rejects(x.local.prisma.localScope.update({ where: { id_epoch: { id: x.expected.scopeId, epoch: 1n } }, data: { state: "READY" } }), /sealed epoch cannot reopen/);
    const updateFail = x.local.prisma.$extends({ query: { localHandover: { update() { throw new Error("Synthetic receipt persistence failure"); } } } });
    await assert.rejects(createLocalHandover({ ...x.queueOptions, database: updateFail, exchange: f.exchange, wall: () => x.at }).advance(x.expected), /persistence failure/);
    assert.equal((await f.local.status(x.expected)).state, "HANDOVER");
    x.time(x.at + 13 * 3600000); // Expired clinical access must not prevent control-plane recovery.
    await f.local.advance({ ...x.expected, epoch: "2" });
    assert.equal((await f.local.status(x.expected)).state, "CLOUD");
    assert.equal(await x.local.prisma.localOperation.count(), 1);
    assert.equal(await x.local.prisma.localGrant.count({ where: { epoch: 2n } }), 0);
    assert.equal(await f.local.controlOnly({ id: x.expected.scopeId, epoch: 2n }), true);
    x.health(false); await assert.rejects(f.local.status(x.expected), /storage unavailable/);
  } finally { await x.close(); }
});

test("a lost final response recovers after cloud commit without reopening either old writer", async () => {
  const f = await fixture(), { x } = f;
  try {
    await f.apply(x.expected); let lost = false;
    const local = createLocalHandover({ ...x.queueOptions, wall: () => x.at, exchange: async (path, input) => {
      const response = await f.exchange(path, input); if (path === "handover/accept" && !lost) { lost = true; throw new Error("Synthetic lost final response"); } return response;
    } });
    await assert.rejects(local.advance(x.expected), /lost final response/);
    assert.equal((await local.status(x.expected)).state, "HANDOVER");
    assert.equal((await x.cloud.prisma.lanClinicScope.findUniqueOrThrow({ where: { id: x.expected.scopeId } })).epoch, 2n);
    await assert.rejects(x.command("secretary", { ...f.command, operationId: randomUUID(), expectedRevision: "1" }));
    await f.local.advance({ scopeId: x.expected.scopeId, epoch: "2" });
    assert.equal((await f.local.status(x.expected)).handoverComplete, true);
    assert.equal(await x.cloud.prisma.auditTrail.count({ where: { action: "LAN_HANDOVER_COMMITTED" } }), 1);
  } finally { await x.close(); }
});
