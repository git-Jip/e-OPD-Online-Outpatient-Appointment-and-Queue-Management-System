import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { createLocalTestDatabase } from "./support/lan-local-database.js";
import { accessFixture, deviceSign } from "./support/lan-access-fixtures.js";
import { createCloudAccess } from "../../src/clinic-outage/access.js";
import { createSnapshotProvider } from "../../src/clinic-outage/snapshotProvider.js";
import { appendPreparedCheckpoint, createCloudCheckpointFeed } from "../../src/clinic-outage/checkpoints.js";
import { createLocalAccess } from "../../src/lan/security/access.js";
import { createSnapshotStore } from "../../src/lan/preparation/store.js";
import { createLocalCheckpointFeed } from "../../src/lan/preparation/feed.js";
import { createPreparationRefresh } from "../../src/lan/preparation/refresh.js";
import { canonical, hash, signEnvelope, randomSecret } from "../../src/lan/security/envelopes.js";

test("complete two-device feed is atomic and durable; gaps, reorder, incomplete grant, changed replay and lost WAN never enable writes", async () => {
  const cloud = await createCloudTestDatabase(), local = await createLocalTestDatabase();
  try {
    const now = Date.now(), f = await accessFixture(cloud, now), clock = { now: () => ({ earliest: now, latest: now + 1 }), anchor() {} };
    const scope = await cloud.prisma.lanClinicScope.findUniqueOrThrow({ where: { id: f.scopeId } });
    await cloud.prisma.appointment.update({ where: { id: f.ids.appointment }, data: { appointmentDate: scope.clinicDate } });
    await cloud.prisma.queueSession.update({ where: { id: f.ids.session }, data: { queueDate: scope.clinicDate } });
    const storage = { activeKeyId: "test-storage", keys: new Map([["test-storage", randomBytes(32)]]) }, cloudKeys = new Map([[f.signer.keyId, f.signer]]);
    const identity = { id: f.serverId, origin: "https://clinic.test", signer: f.appliance }, store = createSnapshotStore({ identity, cloudKeys, storage, clock });
    const provider = createSnapshotProvider({ signer: f.signer, storage });
    const cloudAccess = createCloudAccess({ database: cloud.prisma, signer: f.signer, buildSnapshot: provider, liveSession: async () => {}, now: () => now });
    const access = createLocalAccess({ database: local.prisma, identity, cloudKeys, clock, wall: () => now,
      exchange: input => cloudAccess.redeem(input), importSnapshot: (tx, snapshot, cap) => store.importInitial(tx, snapshot, cap) });
    const prepare = async deviceId => {
      const challenge = await access.challenge({ deviceId, doctorId: f.ids.doctor, publicKey: f.publicKey });
      const prepared = await cloudAccess.prepare({ ...f.prepare, challenge, deviceProof: deviceSign(f.device, challenge.payload) });
      const session = await access.redeem({ challengeId: challenge.payload.id, code: prepared.code, deviceProof: deviceSign(f.device,
        { kind: "REDEEM_DEVICE", codeHash: hash(prepared.code), challengeHash: hash(canonical(challenge)), serverId: f.serverId }) });
      return { ...prepared, session };
    };
    const first = await prepare(f.deviceId), second = await prepare(randomUUID());
    const feed = createLocalCheckpointFeed({ database: local.prisma, identity, cloudKeys, clock, store });
    const reader = createCloudCheckpointFeed({ database: cloud.prisma, signer: f.signer, buildSnapshot: provider, now: () => now });
    const scopeWhere = { id_epoch: { id: f.scopeId, epoch: 1n } };
    const ready = () => local.prisma.localScope.update({ where: scopeWhere, data: { state: "READY" } });
    const assertRetained = async (checkpoint, versions, receipts) => {
      const scope = await local.prisma.localScope.findUnique({ where: scopeWhere });
      assert.equal(scope.checkpoint, BigInt(checkpoint)); assert.equal(scope.state, "BLOCKED");
      assert.equal(await local.prisma.localPreparedSnapshot.count(), versions); assert.equal(await local.prisma.localCloudCheckpoint.count(), receipts);
      assert.equal(await local.prisma.localOperation.count(), 0);
    };
    const nonce = await access.nonce({ token: first.session.token, csrf: first.session.csrf, method: "POST", path: "/api/lan/v1/preparation/refresh", bodyHash: hash("null") });
    const refresh = createPreparationRefresh({ access, feed, identity, clock, exchange: async () => {
      await local.client.query("BEGIN");
      const scope = await local.client.query('SELECT state FROM "LocalScope" WHERE id=$1 FOR UPDATE NOWAIT', [f.scopeId]);
      assert.equal(scope.rows[0].state, "BLOCKED"); await local.client.query("ROLLBACK"); throw new Error("synthetic WAN outage");
    } });
    await ready();
    await assert.rejects(refresh({ token: first.session.token, csrf: first.session.csrf, ...nonce,
      signature: deviceSign(f.device, { kind: "LOCAL_REQUEST", protocolVersion: 1, ...nonce }) }), /synthetic WAN outage/);
    await assertRetained(0, 2, 0);
    const append = (committed, mutate) => cloud.prisma.$transaction(async tx => {
      if (mutate) await tx.patient.update({ where: { id: f.ids.patient }, data: { firstName: mutate } });
      return appendPreparedCheckpoint(tx, { scopeId: f.scopeId, epoch: "1", intentId: randomUUID(), payloadHash: hash(mutate ?? "abort"), committed }, { buildSnapshot: provider, now: () => now });
    }, { isolationLevel: "RepeatableRead" });
    await append(false); await append(true, "First update"); await append(true, "Second update");
    const request = { scopeId: f.scopeId, epoch: "1", from: "0", requestNonce: randomSecret() };
    const response = await reader({ proof: signEnvelope({ kind: "CHECKPOINT_FEED_REQUEST", issuer: f.serverId, audience: "eopd-cloud", serverId: f.serverId,
      ...request, issuedAt: now, expiresAt: now + 30000 }, f.appliance) });
    const signedBody = (change) => {
      const next = structuredClone(response); change(next);
      next.head = signEnvelope({ ...next.head.payload, dataHash: hash(canonical({ checkpoints: next.checkpoints, snapshots: next.snapshots })) }, f.signer); return next;
    };
    await ready(); await assert.rejects(feed.apply({ ...response, checkpoints: response.checkpoints.slice(1) }, request)); await assertRetained(0, 2, 0);
    await assert.rejects(feed.apply(signedBody(next => { next.checkpoints.splice(1, 1); }), request)); await assertRetained(0, 2, 0);
    await assert.rejects(feed.apply(signedBody(next => { next.checkpoints.reverse(); }), request)); await assertRetained(0, 2, 0);
    await assert.rejects(feed.apply(response, { ...request, requestNonce: randomSecret() })); await assertRetained(0, 2, 0);
    await assert.rejects(feed.apply(signedBody(next => {
      const p = next.checkpoints[1].payload; p.changes = p.changes.filter(change => change.grantId !== second.grantId);
      next.checkpoints[1] = signEnvelope(p, f.signer);
      next.snapshots = next.snapshots.filter(snapshot => !(snapshot.manifest.payload.grantId === second.grantId && snapshot.manifest.payload.checkpoint === "1"));
    }), request)); await assertRetained(0, 2, 0);
    await assert.rejects(feed.apply(signedBody(next => { next.snapshots[0].projection.patients[0].firstName = "Corrupted"; }), request)); await assertRetained(0, 2, 0);
    const result = await feed.apply(response, request);
    assert.equal(result.writeReady, false); await assertRetained(2, 6, 3);
    await local.prisma.$disconnect();
    assert.deepEqual(await feed.apply(response, request), result); await assertRetained(2, 6, 3); // Lost acknowledgment/reconnect retry.
    assert.equal((await local.prisma.$transaction(tx => store.load(tx, first.grantId, "2"))).projection.patients[0].firstName, "Second update");
    await assert.rejects(feed.apply(signedBody(next => {
      next.checkpoints[1] = signEnvelope({ ...next.checkpoints[1].payload, payloadHash: hash("changed-terminal-intent") }, f.signer);
    }), request)); await assertRetained(2, 6, 3);
    await cloud.prisma.user.update({ where: { id: f.ids.user }, data: { deletedAt: new Date(now) } }); await append(true);
    const lastRequest = { ...request, from: "2", requestNonce: randomSecret() };
    const revoked = await reader({ proof: signEnvelope({ kind: "CHECKPOINT_FEED_REQUEST", issuer: f.serverId, audience: "eopd-cloud", serverId: f.serverId,
      ...lastRequest, issuedAt: now, expiresAt: now + 30000 }, f.appliance) });
    await feed.apply(revoked, lastRequest); await assertRetained(3, 6, 4);
    assert.equal(await local.prisma.localGrant.count({ where: { revokedAt: { not: null } } }), 2);
    await assert.rejects(access.nonce({ token: first.session.token, csrf: first.session.csrf, method: "POST", path: "/api/lan/v1/preparation/status", bodyHash: hash("null") }));
  } finally { await local.close(); await cloud.close(); }
});
