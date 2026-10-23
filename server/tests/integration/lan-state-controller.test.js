import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { createLocalTestDatabase } from "./support/lan-local-database.js";
import { accessFixture, deviceSign } from "./support/lan-access-fixtures.js";
import { insert } from "./support/lan-fixtures.js";
import { createCloudAccess } from "../../src/clinic-outage/access.js";
import { createSnapshotProvider } from "../../src/clinic-outage/snapshotProvider.js";
import { createCloudAuthority } from "../../src/clinic-outage/authority.js";
import { createCloudArming } from "../../src/clinic-outage/arming.js";
import { createCloudCheckpointFeed } from "../../src/clinic-outage/checkpoints.js";
import { createCloudControl } from "../../src/clinic-outage/control.js";
import { writerBarrier } from "../../src/clinic-outage/barrier.js";
import { createLocalAccess } from "../../src/lan/security/access.js";
import { createSnapshotStore } from "../../src/lan/preparation/store.js";
import { createLocalCheckpointFeed } from "../../src/lan/preparation/feed.js";
import { createLocalTakeover } from "../../src/lan/authority/takeover.js";
import { createLocalInvalidation } from "../../src/lan/authority/invalidation.js";
import { createLocalAuthorityLifecycle } from "../../src/lan/authority/lifecycle.js";
import { createOutageSupervisor } from "../../src/lan/connection/supervisor.js";
import { appendJournal } from "../../src/lan/journal.js";
import { canonical, hash } from "../../src/lan/security/envelopes.js";

async function fixture() {
  const cloud = await createCloudTestDatabase(); let local;
  try {
    local = await createLocalTestDatabase();
    const at = Date.now(), f = await accessFixture(cloud, at), scope = await cloud.prisma.lanClinicScope.findUnique({ where: { id: f.scopeId } });
    await cloud.prisma.appointment.update({ where: { id: f.ids.appointment }, data: { appointmentDate: scope.clinicDate, status: "CONFIRMED" } });
    await cloud.prisma.queueSession.update({ where: { id: f.ids.session }, data: { queueDate: scope.clinicDate } });
    await cloud.prisma.lanClinicScope.update({ where: { id: f.scopeId }, data: { state: "CLOUD" } });
    const coverageHash = "c".repeat(64);
    await cloud.prisma.lanScopeFence.create({ data: { scopeId: f.scopeId, serverId: f.serverId, epoch: 1n, coverageHash, protectedAt: new Date(at - 1000) } });
    await insert(cloud.client, "DoctorSchedule", { id: randomUUID(), doctorId: f.ids.doctor,
      dayOfWeek: new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "Asia/Manila" }).format(at).toUpperCase(), startTime: "08:00", endTime: "17:00",
      effectiveFrom: scope.clinicDate, createdById: f.ids.user, updatedAt: new Date(at) });
    await insert(cloud.client, "DoctorServicePriceRule", { id: randomUUID(), doctorId: f.ids.doctor, code: "OPD_CONSULTATION", category: "APPOINTMENT",
      name: "Synthetic consultation", amount: "100.00", createdById: f.ids.user, updatedById: f.ids.user, updatedAt: new Date(at) });
    const storage = { activeKeyId: "synthetic", keys: new Map([["synthetic", randomBytes(32)]]) }, bootId = randomUUID();
    const identity = { id: f.serverId, origin: "https://clinic.test", signer: f.appliance }, cloudKeys = new Map([[f.signer.keyId, f.signer]]);
    let cloudTime = at, trustedTime = at, mono = 0, alive = true, network = "ONLINE", invalidHead = false;
    const clock = { now: () => ({ earliest: trustedTime, latest: trustedTime }), anchor() {}, invalidate() {} };
    const provider = createSnapshotProvider({ signer: f.signer, storage }), store = createSnapshotStore({ identity, cloudKeys, storage, clock });
    const cloudAccess = createCloudAccess({ database: cloud.prisma, signer: f.signer, buildSnapshot: provider, liveSession: async () => {}, now: () => cloudTime });
    const access = createLocalAccess({ database: local.prisma, identity, cloudKeys, clock, wall: () => at, monotonic: () => 0,
      exchange: input => cloudAccess.redeem(input), importSnapshot: (tx, snapshot, cap) => store.importInitial(tx, snapshot, cap) });
    const challenge = await access.challenge({ deviceId: f.deviceId, doctorId: f.ids.doctor, publicKey: f.publicKey });
    const prepared = await cloudAccess.prepare({ ...f.prepare, challenge, deviceProof: deviceSign(f.device, challenge.payload) });
    await access.redeem({ challengeId: challenge.payload.id, code: prepared.code, deviceProof: deviceSign(f.device, {
      kind: "REDEEM_DEVICE", codeHash: hash(prepared.code), challengeHash: hash(canonical(challenge)), serverId: f.serverId }) });
    for (const name of ["20261021180000_lan_domain_fences", "20261021190000_lan_gateway_evidence"]) await cloud.client.query(await readFile(new URL(`../../prisma/migrations/${name}/migration.sql`, import.meta.url), "utf8"));
    const options = { database: local.prisma, identity, cloudKeys, clock, bootId, store, coverageHash, isAlive: () => alive };
    const lifecycle = createLocalAuthorityLifecycle(options); await lifecycle.initialize();
    const takeover = createLocalTakeover(options), invalidate = createLocalInvalidation(options), feed = createLocalCheckpointFeed(options);
    const authority = createCloudAuthority({ database: cloud.prisma, signer: f.signer, buildSnapshot: provider, now: () => cloudTime, globalGuard: writerBarrier });
    const control = createCloudControl({ database: cloud.prisma, signer: f.signer, authority, coverageHash, now: () => cloudTime,
      qualify: async () => coverageHash, arm: createCloudArming({ database: cloud.prisma, signer: f.signer, buildSnapshot: provider, coverageHash, now: () => cloudTime, globalGuard: writerBarrier }) });
    const cloudFeed = createCloudCheckpointFeed({ database: cloud.prisma, signer: f.signer, buildSnapshot: provider, now: () => cloudTime });
    const exchange = async (path, input) => {
      if (network !== "ONLINE") throw Object.assign(new Error("synthetic failure"), { code: network === "OUTAGE" ? "CLOUD_TRANSPORT_UNAVAILABLE" : "AUTH_REFUSED" });
      if (path === "checkpoints/read") return cloudFeed(input);
      const result = await control[path === "control/ack" ? "acknowledge" : path.split("/").at(-1)](input);
      if (invalidHead && path === "control/read") result.head.signature = "invalid";
      return result;
    };
    const supervisor = createOutageSupervisor({ ...options, lifecycle, takeover, invalidate, feed, exchange, wall: () => cloudTime, monotonic: () => mono });
    const expected = { scopeId: f.scopeId, epoch: "1" };
    return { cloud, local, f, at, options, lifecycle, takeover, authority, supervisor, control, expected,
      tick: async () => { mono += 2000; await supervisor.tick(expected); }, network: value => { network = value; }, invalid: value => { invalidHead = value; },
      advanceCloud: milliseconds => { cloudTime = at + milliseconds; trustedTime = cloudTime; }, expire: value => { trustedTime = value; }, health: value => { alive = value; }, state: async () => (await lifecycle.status(expected)).state,
      close: async () => { supervisor.close(); await local.close(); await cloud.close(); } };
  } catch (error) { await local?.close(); await cloud.close(); throw error; }
}

test("supervisor imports unseen aborted reservations before adopting only the current intent predecessor", async () => {
  const x = await fixture();
  try {
    await x.tick();
    for (let index = 0; index < 2; index++) {
      const intentId = randomUUID();
      await x.authority.reserve([{ scopeId: x.f.scopeId, intentId }], String(index).repeat(64));
      await x.authority.recoverAbort(intentId);
    }
    const current = randomUUID();
    await x.authority.reserve([{ scopeId: x.f.scopeId, intentId: current }], "f".repeat(64));
    await x.tick();
    assert.equal((await x.cloud.prisma.lanWriteIntent.findUnique({ where: { id: current } })).state, "ACKNOWLEDGED");
    const authority = await x.local.prisma.localAuthority.findFirst();
    assert.equal(authority.controlSequence, 3n);
    assert.equal(authority.pendingIntentId, current);
    assert.equal(await x.local.prisma.localCloudCheckpoint.count(), 2);
    assert.equal((await x.local.prisma.localScope.findFirst()).checkpoint, 0n);
    await x.authority.recoverAbort(current);
    await x.tick();
    assert.equal(await x.state(), "READY");
  } finally { await x.close(); }
});

test("server supervisor arms actual preparation, blocks cloud writes, takes over only qualified outage and seals before reconnect", async () => {
  const x = await fixture();
  try {
    await x.tick(); assert.equal(await x.state(), "READY");
    const intentId = randomUUID(); await x.authority.reserve([{ scopeId: x.f.scopeId, intentId }], "a".repeat(64));
    await x.tick(); assert.equal(await x.state(), "BLOCKED");
    assert.equal((await x.cloud.prisma.lanWriteIntent.findUnique({ where: { id: intentId } })).state, "ACKNOWLEDGED");
    await x.cloud.prisma.$transaction(async tx => {
      await x.authority.claim(tx, [intentId]);
      await tx.appointment.update({ where: { id: x.f.ids.appointment }, data: { diagnosis: "Synthetic online diagnosis" } });
      await x.authority.complete(tx, [intentId]);
    }, { isolationLevel: "RepeatableRead" });
    await x.tick(); assert.equal(await x.state(), "READY");
    assert.equal((await x.local.prisma.localScope.findUnique({ where: { id_epoch: { id: x.f.scopeId, epoch: 1n } } })).checkpoint, 1n);
    x.network("OUTAGE"); await x.tick(); await x.tick(); assert.equal(await x.state(), "READY");
    await x.tick(); assert.equal(await x.state(), "LOCAL");
    await assert.rejects(x.cloud.prisma.appointment.update({ where: { id: x.f.ids.appointment }, data: { diagnosis: "Must not save" } }), /CLINIC_SCOPE_PAUSED/);
    const grant = await x.local.prisma.localGrant.findFirst();
    await appendJournal(x.local.prisma, { id: randomUUID(), scopeId: x.f.scopeId, epoch: 1n, grantId: grant.id, userId: grant.userId,
      deviceId: grant.deviceId, kind: "SYNTHETIC", payloadHash: "b".repeat(64), encryptedPayload: Buffer.alloc(28), keyId: "synthetic", capturedAt: new Date(x.at) },
    tx => x.takeover.authorizeWrite(tx, x.expected), () => new Date(x.at));
    const uncertain = randomUUID(); await x.authority.reserve([{ scopeId: x.f.scopeId, intentId: uncertain }], "d".repeat(64));
    x.network("ONLINE"); await x.tick();
    assert.equal(await x.state(), "SEALED");
    assert.equal((await x.cloud.prisma.lanClinicScope.findUnique({ where: { id: x.f.scopeId } })).state, "RECONCILING");
    assert.equal((await x.cloud.prisma.lanWriteIntent.findUnique({ where: { id: uncertain } })).state, "ABORTED");
    assert.equal(await x.local.prisma.localOperation.count(), 1);
    await x.tick(); assert.equal(await x.state(), "SEALED");
    await assert.rejects(x.authority.reserve([{ scopeId: x.f.scopeId, intentId: randomUUID() }], "e".repeat(64)), /paused/);
  } finally { await x.close(); }
});

test("authentication, forged replies, flapping WAN and expired access cannot select a local writer", async () => {
  const x = await fixture();
  try {
    await x.tick(); assert.equal(await x.state(), "READY");
    x.network("AUTH_REFUSED"); await x.tick(); assert.equal(await x.state(), "BLOCKED");
    x.network("OUTAGE"); await x.tick(); await x.tick(); await x.tick(); assert.equal(await x.state(), "BLOCKED");
    x.network("ONLINE"); await x.tick(); assert.equal(await x.state(), "READY");
    x.invalid(true); await x.tick(); assert.equal(await x.state(), "BLOCKED");
    x.invalid(false); await x.tick(); assert.equal(await x.state(), "READY");
    x.network("OUTAGE"); await x.tick(); await x.tick(); x.network("ONLINE"); await x.tick();
    x.network("OUTAGE"); await x.tick(); await x.tick(); assert.equal(await x.state(), "READY");
    const row = await x.local.prisma.localScope.findUnique({ where: { id_epoch: { id: x.f.scopeId, epoch: 1n } } });
    x.expire(+row.expiresAt); await x.tick(); assert.equal(await x.state(), "BLOCKED");
  } finally { await x.close(); }
});

test("the server loop runs without a browser and database ownership loss never reports a writable scope", async () => {
  const x = await fixture();
  try {
    x.supervisor.start();
    const deadline = Date.now() + 5000;
    while (await x.state() !== "READY") { assert.ok(Date.now() < deadline, "server loop must prepare without browser activity"); await new Promise(resolve => setTimeout(resolve, 20)); }
    x.health(false);
    await assert.rejects(x.lifecycle.status(x.expected), /process ownership/);
    await x.tick();
    assert.equal((await x.local.prisma.localScope.findUnique({ where: { id_epoch: { id: x.f.scopeId, epoch: 1n } } })).state, "READY");
    x.health(true);
  } finally { await x.close(); }
});

test("a dead cloud request is recovered only after the scope lock drains; its late permit cannot revive", async () => {
  const x = await fixture();
  try {
    await x.tick(); const intentId = randomUUID();
    await x.authority.reserve([{ scopeId: x.f.scopeId, intentId }], "a".repeat(64));
    await x.tick(); assert.equal(await x.state(), "BLOCKED");
    x.advanceCloud(60000); await x.tick();
    assert.equal((await x.cloud.prisma.lanWriteIntent.findUnique({ where: { id: intentId } })).state, "ABORTED");
    assert.equal(await x.state(), "READY");
    assert.equal(await x.local.prisma.localCloudCheckpoint.count(), 1);
    assert.equal((await x.local.prisma.localScope.findUnique({ where: { id_epoch: { id: x.f.scopeId, epoch: 1n } } })).checkpoint, 0n);
    await assert.rejects(x.cloud.prisma.$transaction(tx => x.authority.claim(tx, [intentId])), /Write authority changed/);
  } finally { await x.close(); }
});

test("the supervisor imports each previous terminal receipt before acknowledging the next cloud intent", async () => {
  const x = await fixture();
  try {
    await x.tick(); assert.equal(await x.state(), "READY");
    const first = randomUUID(), second = randomUUID(), third = randomUUID();
    const localKey = { scopeId_epoch: { scopeId: x.f.scopeId, epoch: 1n } };
    await x.authority.reserve([{ scopeId: x.f.scopeId, intentId: first }], "1".repeat(64));
    await x.tick();
    await x.cloud.prisma.$transaction(async tx => {
      await x.authority.claim(tx, [first]);
      await tx.appointment.update({ where: { id: x.f.ids.appointment }, data: { diagnosis: "Synthetic sequential cloud diagnosis" } });
      await x.authority.complete(tx, [first]);
    }, { isolationLevel: "RepeatableRead" });
    // Reserve immediately, without an intermediate supervisor poll or ARM.
    await x.authority.reserve([{ scopeId: x.f.scopeId, intentId: second }], "2".repeat(64));
    assert.equal(await x.local.prisma.localCloudCheckpoint.count(), 0);
    assert.equal((await x.local.prisma.localAuthority.findUniqueOrThrow({ where: localKey })).controlSequence, 1n);
    await x.tick();
    assert.equal((await x.cloud.prisma.lanWriteIntent.findUniqueOrThrow({ where: { id: second } })).state, "ACKNOWLEDGED");
    const firstReceipt = await x.local.prisma.localCloudCheckpoint.findUniqueOrThrow({ where: { scopeId_epoch_intentId: { scopeId: x.f.scopeId, epoch: 1n, intentId: first } } });
    assert.equal(firstReceipt.committed, true); assert.equal(firstReceipt.sequence, 1n);
    assert.equal((await x.local.prisma.localScope.findUniqueOrThrow({ where: { id_epoch: { id: x.f.scopeId, epoch: 1n } } })).checkpoint, 1n);
    const secondAuthority = await x.local.prisma.localAuthority.findUniqueOrThrow({ where: localKey });
    assert.equal(secondAuthority.pendingIntentId, second); assert.equal(secondAuthority.controlSequence, 2n);
    assert.equal(await x.state(), "BLOCKED");
    // An abort does not move the checkpoint cursor; its retained terminal
    // receipt is still required before the following writer can be admitted.
    await x.authority.recoverAbort(second);
    await x.authority.reserve([{ scopeId: x.f.scopeId, intentId: third }], "3".repeat(64));
    assert.equal(await x.local.prisma.localCloudCheckpoint.count(), 1);
    await x.tick();
    assert.equal((await x.cloud.prisma.lanWriteIntent.findUniqueOrThrow({ where: { id: third } })).state, "ACKNOWLEDGED");
    const secondReceipt = await x.local.prisma.localCloudCheckpoint.findUniqueOrThrow({ where: { scopeId_epoch_intentId: { scopeId: x.f.scopeId, epoch: 1n, intentId: second } } });
    assert.equal(secondReceipt.committed, false); assert.equal(secondReceipt.previousSequence, 1n); assert.equal(secondReceipt.sequence, 1n);
    const thirdAuthority = await x.local.prisma.localAuthority.findUniqueOrThrow({ where: localKey });
    assert.equal(thirdAuthority.pendingIntentId, third); assert.equal(thirdAuthority.controlSequence, 3n);
    assert.equal(await x.state(), "BLOCKED");
    await x.authority.recoverAbort(third); await x.tick(); assert.equal(await x.state(), "READY");
  } finally { await x.close(); }
});
