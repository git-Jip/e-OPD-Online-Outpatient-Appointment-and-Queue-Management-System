import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { createLocalTestDatabase } from "./support/lan-local-database.js";
import { accessFixture, deviceSign } from "./support/lan-access-fixtures.js";
import { insert } from "./support/lan-fixtures.js";
import { createCloudAccess } from "../../src/clinic-outage/access.js";
import { createSnapshotProvider } from "../../src/clinic-outage/snapshotProvider.js";
import { createCloudAuthority } from "../../src/clinic-outage/authority.js";
import { createCloudArming } from "../../src/clinic-outage/arming.js";
import { createCloudCheckpointFeed } from "../../src/clinic-outage/checkpoints.js";
import { createLocalAccess } from "../../src/lan/security/access.js";
import { createAccessClock } from "../../src/lan/security/clock.js";
import { createSnapshotStore } from "../../src/lan/preparation/store.js";
import { createLocalCheckpointFeed } from "../../src/lan/preparation/feed.js";
import { createLocalTakeover } from "../../src/lan/authority/takeover.js";
import { createLocalInvalidation } from "../../src/lan/authority/invalidation.js";
import { appendJournal } from "../../src/lan/journal.js";
import { canonical, hash, randomSecret, signEnvelope } from "../../src/lan/security/envelopes.js";

const coverageHash = "c".repeat(64);
async function fixture() {
  const cloud = await createCloudTestDatabase(); let local;
  try {
    local = await createLocalTestDatabase();
    const at = Date.now(), f = await accessFixture(cloud, at), date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(at);
    await cloud.client.query('UPDATE "Appointment" SET status=\'CONFIRMED\', "appointmentDate"=$1 WHERE id=$2', [date, f.ids.appointment]);
    await cloud.client.query('UPDATE "QueueSession" SET "queueDate"=$1 WHERE id=$2', [date, f.ids.session]);
    await cloud.client.query('UPDATE "LanClinicScope" SET state=\'CLOUD\' WHERE id=$1', [f.scopeId]);
    await insert(cloud.client, "LanScopeFence", { scopeId: f.scopeId, serverId: f.serverId, epoch: "1", coverageHash, protectedAt: new Date(at - 1000) });
    await insert(cloud.client, "DoctorSchedule", { id: randomUUID(), doctorId: f.ids.doctor,
      dayOfWeek: new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "Asia/Manila" }).format(at).toUpperCase(),
      startTime: "08:00", endTime: "17:00", effectiveFrom: date, createdById: f.ids.user, updatedAt: new Date(at) });
    await insert(cloud.client, "DoctorServicePriceRule", { id: randomUUID(), doctorId: f.ids.doctor, code: "OPD_CONSULTATION", category: "APPOINTMENT",
      name: "Synthetic consultation", amount: "100.00", createdById: f.ids.user, updatedById: f.ids.user, updatedAt: new Date(at) });
    const storage = { activeKeyId: "synthetic-storage", keys: new Map([["synthetic-storage", randomBytes(32)]]) };
    const identity = { id: f.serverId, origin: "https://clinic.test", signer: f.appliance }, cloudKeys = new Map([[f.signer.keyId, f.signer]]);
    const clock = { now: () => ({ earliest: at, latest: at }), anchor() {} }, bootId = randomUUID(), expected = { scopeId: f.scopeId, epoch: "1" };
    const provider = createSnapshotProvider({ signer: f.signer, storage }), store = createSnapshotStore({ identity, cloudKeys, storage, clock });
    const cloudAccess = createCloudAccess({ database: cloud.prisma, signer: f.signer, buildSnapshot: provider, liveSession: async () => {}, now: () => at });
    const access = createLocalAccess({ database: local.prisma, identity, cloudKeys, clock, wall: () => at, monotonic: () => 0,
      exchange: input => cloudAccess.redeem(input), importSnapshot: (tx, snapshot, cap) => store.importInitial(tx, snapshot, cap) });
    const challenge = await access.challenge({ deviceId: f.deviceId, doctorId: f.ids.doctor, publicKey: f.publicKey });
    const prep = await cloudAccess.prepare({ ...f.prepare, challenge, deviceProof: deviceSign(f.device, challenge.payload) });
    await access.redeem({ challengeId: challenge.payload.id, code: prep.code, deviceProof: deviceSign(f.device, {
      kind: "REDEEM_DEVICE", codeHash: hash(prep.code), challengeHash: hash(canonical(challenge)), serverId: f.serverId }) });
    await local.prisma.localAuthority.create({ data: { scopeId: f.scopeId, epoch: 1n, bootId } });
    const options = { database: local.prisma, identity, cloudKeys, clock, bootId, store, coverageHash };
    const takeover = createLocalTakeover(options), arm = createCloudArming({ database: cloud.prisma, signer: f.signer, buildSnapshot: provider, coverageHash, now: () => at });
    const authority = createCloudAuthority({ database: cloud.prisma, signer: f.signer, buildSnapshot: provider, now: () => at });
    const invalidate = createLocalInvalidation(options), state = async () => (await local.prisma.localScope.findUnique({ where: { id_epoch: { id: f.scopeId, epoch: 1n } } })).state;
    return { cloud, local, f, at, storage, expected, provider, store, options, takeover, arm, authority, invalidate, state,
      ready: async () => takeover.arm(await arm(await takeover.request(expected)), expected),
      close: async () => { await local.close(); await cloud.close(); } };
  } catch (error) { await local?.close(); await cloud.close(); throw error; }
}

test("actual prepared snapshot/grant arms and takes local ownership; retained proof remains bounded by preparation", async () => {
  const x = await fixture();
  try {
    assert.equal(await x.state(), "BLOCKED"); assert.equal((await x.ready()).state, "READY");
    assert.deepEqual(await x.takeover.takeover(x.expected), { state: "LOCAL", epoch: "1", checkpoint: "0" });
    assert.equal((await x.local.prisma.$transaction(tx => x.takeover.authorizeWrite(tx, x.expected))).state, "LOCAL");
    assert.equal((await x.takeover.takeover(x.expected)).state, "LOCAL");
    await assert.rejects(x.takeover.request(x.expected), /Local work/);
    const expiresAt = +(await x.local.prisma.localScope.findUnique({ where: { id_epoch: { id: x.f.scopeId, epoch: 1n } } })).expiresAt;
    const expired = createLocalTakeover({ ...x.options, clock: { now: () => ({ earliest: expiresAt, latest: expiresAt }) } });
    await assert.rejects(x.local.prisma.$transaction(tx => expired.authorizeWrite(tx, x.expected)), /authority is unavailable/);
    assert.equal((await x.cloud.prisma.lanClinicScope.findUnique({ where: { id: x.f.scopeId } })).state, "CLOUD"); // Offline takeover never fabricates a cloud handover.
    assert.equal(await x.local.prisma.localOperation.count(), 0); assert.equal(await x.local.prisma.localPreparedSnapshot.count(), 1);
  } finally { await x.close(); }
});

test("takeover and invalidation race on the same durable lock and cannot both win", async () => {
  const x = await fixture();
  try {
    await x.ready(); const request = { scopeId: x.f.scopeId, intentId: randomUUID() };
    await x.authority.reserve([request], "a".repeat(64)); const message = await x.authority.intentMessage(request.intentId);
    const results = await Promise.allSettled([x.takeover.takeover(x.expected), x.invalidate(message)]);
    assert.equal(results.filter(row => row.status === "fulfilled").length, 1);
    if (results[0].status === "fulfilled") {
      assert.equal(await x.state(), "LOCAL"); assert.equal(await x.local.prisma.localBlockedIntent.count(), 0);
      await assert.rejects(x.invalidate(message));
    } else {
      assert.equal(await x.state(), "BLOCKED"); assert.equal(await x.local.prisma.localBlockedIntent.count(), 1);
      await x.authority.acknowledge(request.intentId, results[1].value);
      await assert.rejects(x.takeover.takeover(x.expected));
    }
  } finally { await x.close(); }
});

test("stale arming loses to a new control intent; exact terminal feed is required before rearming", async () => {
  const x = await fixture();
  try {
    const request = await x.takeover.request(x.expected), response = await x.arm(request);
    const intent = { scopeId: x.f.scopeId, intentId: randomUUID() };
    await x.authority.reserve([intent], "a".repeat(64));
    await x.authority.acknowledge(intent.intentId, await x.invalidate(await x.authority.intentMessage(intent.intentId)));
    await assert.rejects(x.takeover.arm(response, x.expected));
    await assert.rejects(x.takeover.request(x.expected), /terminal checkpoint/);
    await x.authority.recoverAbort(intent.intentId);
    await assert.rejects(x.takeover.request(x.expected), /terminal checkpoint/);
    const feedRequest = { ...x.expected, from: "0", requestNonce: randomSecret() };
    const feed = createCloudCheckpointFeed({ database: x.cloud.prisma, signer: x.f.signer, buildSnapshot: x.provider, now: () => x.at });
    const batch = await feed({ proof: signEnvelope({ ...feedRequest, kind: "CHECKPOINT_FEED_REQUEST", issuer: x.f.serverId,
      audience: "eopd-cloud", serverId: x.f.serverId, issuedAt: x.at, expiresAt: x.at + 30000 }, x.f.appliance) });
    const consumer = createLocalCheckpointFeed(x.options);
    await consumer.apply(batch, feedRequest);
    assert.equal(await x.local.prisma.localCloudCheckpoint.count(), 1);
    // A second transaction in one command may arrive before a new ARM exchange.
    // Only the fully imported terminal receipt permits replacing its predecessor.
    const next = { scopeId: x.f.scopeId, intentId: randomUUID() };
    await x.authority.reserve([next], "b".repeat(64));
    const nextMessage = await x.authority.intentMessage(next.intentId);
    await x.authority.acknowledge(next.intentId, await x.invalidate(nextMessage));
    await assert.rejects(x.takeover.request(x.expected), /terminal checkpoint/);
    await x.authority.recoverAbort(next.intentId);
    const nextFeed = { ...feedRequest, requestNonce: randomSecret() };
    await consumer.apply(await feed({ proof: signEnvelope({ ...nextFeed, kind: "CHECKPOINT_FEED_REQUEST", issuer: x.f.serverId,
      audience: "eopd-cloud", serverId: x.f.serverId, issuedAt: x.at, expiresAt: x.at + 30000 }, x.f.appliance) }), nextFeed);
    assert.equal(await x.local.prisma.localCloudCheckpoint.count(), 2);
    assert.equal((await x.ready()).state, "READY"); assert.equal((await x.takeover.takeover(x.expected)).state, "LOCAL");
    assert.equal(await x.local.prisma.localOperation.count(), 0);
  } finally { await x.close(); }
});

test("arming rejects missing keys, corrupt data, signed identity substitution and unavailable cloud grant", async () => {
  const x = await fixture();
  try {
    const key = x.storage.keys.get("synthetic-storage"); x.storage.keys.delete("synthetic-storage");
    await assert.rejects(x.takeover.request(x.expected), /snapshot unavailable/); x.storage.keys.set("synthetic-storage", key);
    const unknownKeys = createLocalTakeover({ ...x.options, cloudKeys: new Map() });
    await assert.rejects(unknownKeys.request(x.expected));
    await assert.rejects(x.takeover.request({ ...x.expected, epoch: "2" }));
    for (const change of [{ roleCode: "OPD_STAFF" }, { deviceId: randomUUID() }, { userId: randomUUID() }, { doctorId: randomUUID() }, { epoch: "2" }]) {
      const substituted = createLocalTakeover({ ...x.options, store: { ...x.store, load: async (...args) => {
        const snapshot = await x.store.load(...args);
        return { ...snapshot, manifest: signEnvelope({ ...snapshot.manifest.payload, ...change }, x.f.signer) };
      } } });
      await assert.rejects(substituted.request(x.expected));
    }
    const corrupt = createLocalTakeover({ ...x.options, store: { ...x.store, load: async (...args) => {
      const snapshot = await x.store.load(...args); snapshot.projection.patients[0].firstName = "Corrupt synthetic name"; return snapshot;
    } } });
    await assert.rejects(corrupt.request(x.expected), /selection\/hash/);
    const request = await x.takeover.request(x.expected);
    await x.cloud.prisma.lanPreparation.updateMany({ data: { revokedAt: new Date(x.at) } });
    await assert.rejects(x.arm(request), /arming grant/);
    assert.equal(await x.state(), "BLOCKED"); assert.equal(await x.local.prisma.localPreparedSnapshot.count(), 1);
  } finally { await x.close(); }
});

test("restart, unanchored clock, rollback and suspend deny ownership without releasing cloud protection", async () => {
  const x = await fixture();
  try {
    await x.ready();
    await assert.rejects(createLocalTakeover({ ...x.options, bootId: randomUUID() }).takeover(x.expected), /Restarted/);
    let wall = x.at, mono = 0;
    const clock = createAccessClock({ wall: () => wall, monotonic: () => mono });
    const guarded = createLocalTakeover({ ...x.options, clock });
    await assert.rejects(guarded.takeover(x.expected), /revalidation/);
    clock.anchor(x.at, 0); wall -= 3000;
    await assert.rejects(guarded.takeover(x.expected), /revalidation/);
    wall = x.at; mono = 0; clock.anchor(x.at, 0); wall += 6001; mono += 6001;
    await assert.rejects(guarded.takeover(x.expected), /revalidation/);
    assert.equal(await x.state(), "READY");
    assert.equal(await x.cloud.prisma.lanScopeFence.count(), 1); assert.equal(await x.local.prisma.localPreparedSnapshot.count(), 1);
  } finally { await x.close(); }
});

test("losing clock confidence during an authorized mutation rolls back both local facts and journal", async () => {
  const x = await fixture();
  try {
    await x.ready(); await x.takeover.takeover(x.expected);
    const before = await x.local.prisma.localScope.findUnique({ where: { id_epoch: { id: x.f.scopeId, epoch: 1n } } });
    const grant = await x.local.prisma.localGrant.findFirst();
    for (const failure of ["invalidate", "suspend"]) {
      let wall = x.at, mono = 0, mutated = false;
      const clock = createAccessClock({ wall: () => wall, monotonic: () => mono }); clock.anchor(x.at, 0);
      const owner = createLocalTakeover({ ...x.options, clock });
      await assert.rejects(appendJournal(x.local.prisma, { id: randomUUID(), scopeId: x.f.scopeId, epoch: 1n, grantId: grant.id,
        userId: grant.userId, deviceId: grant.deviceId, kind: "SYNTHETIC_TEST", payloadHash: "a".repeat(64),
        encryptedPayload: Buffer.alloc(28), keyId: "synthetic-storage", capturedAt: new Date(x.at) }, async tx => {
        await owner.authorizeWrite(tx, x.expected);
        await tx.localScope.update({ where: { id_epoch: { id: x.f.scopeId, epoch: 1n } }, data: { encryptedSnapshot: Buffer.alloc(32, 7) } });
        mutated = true;
        if (failure === "invalidate") clock.invalidate(); else { wall += 6001; mono += 6001; }
      }, () => new Date(clock.now().latest)), /revalidation/);
      assert.equal(mutated, true);
      const after = await x.local.prisma.localScope.findUnique({ where: { id_epoch: { id: x.f.scopeId, epoch: 1n } } });
      assert.deepEqual(after.encryptedSnapshot, before.encryptedSnapshot); assert.equal(after.journalSequence, 0n);
      assert.equal(await x.local.prisma.localOperation.count(), 0); assert.equal(await x.local.prisma.localPreparedSnapshot.count(), 1);
    }
  } finally { await x.close(); }
});
