import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { accessFixture } from "./support/lan-access-fixtures.js";
import { createCloudAccess } from "../../src/clinic-outage/access.js";
import { createSnapshotProvider } from "../../src/clinic-outage/snapshotProvider.js";
import { appendPreparedCheckpoint, createCloudCheckpointFeed } from "../../src/clinic-outage/checkpoints.js";
import { canonical, hash, signEnvelope, verifyEnvelope, randomSecret } from "../../src/lan/security/envelopes.js";

test("cloud terminal checkpoint and exact encrypted versions commit together; feed keeps aborts, identity, revocation and request binding", async () => {
  const db = await createCloudTestDatabase();
  try {
    const now = Date.now(), f = await accessFixture(db, now), keys = new Map([[f.signer.keyId, f.signer]]);
    const scope = await db.prisma.lanClinicScope.findUniqueOrThrow({ where: { id: f.scopeId } });
    await db.prisma.appointment.update({ where: { id: f.ids.appointment }, data: { appointmentDate: scope.clinicDate } });
    await db.prisma.queueSession.update({ where: { id: f.ids.session }, data: { queueDate: scope.clinicDate } });
    const storage = { activeKeyId: "test-storage", keys: new Map([["test-storage", randomBytes(32)]]) };
    const builder = createSnapshotProvider({ signer: f.signer, storage });
    const access = createCloudAccess({ database: db.prisma, signer: f.signer, buildSnapshot: builder, liveSession: async () => {}, now: () => now });
    const prepared = await access.prepare(f.prepare);
    const terminal = { scopeId: f.scopeId, epoch: "1", intentId: randomUUID(), payloadHash: hash("synthetic-mutation"), committed: true };
    const append = (tx, input) => appendPreparedCheckpoint(tx, input, { buildSnapshot: builder, now: () => now });
    await assert.rejects(db.prisma.$transaction(async tx => {
      await tx.patient.update({ where: { id: f.ids.patient }, data: { firstName: "Must roll back" } });
      await append(tx, terminal); throw new Error("failure before terminal commit");
    }, { isolationLevel: "RepeatableRead" }), /failure before terminal commit/);
    assert.equal((await db.prisma.patient.findUnique({ where: { id: f.ids.patient } })).firstName, "Test");
    assert.equal(await db.prisma.lanCloudCheckpoint.count(), 0); assert.equal(await db.prisma.lanPreparedSnapshot.count(), 1);
    const aborted = { ...terminal, intentId: randomUUID(), committed: false };
    await db.prisma.$transaction(tx => append(tx, aborted), { isolationLevel: "RepeatableRead" });
    const commit = await db.prisma.$transaction(async tx => {
      await tx.patient.update({ where: { id: f.ids.patient }, data: { firstName: "Committed" } });
      return append(tx, terminal);
    }, { isolationLevel: "RepeatableRead" });
    assert.equal(commit.sequence, 1n);
    assert.equal((await db.prisma.$transaction(tx => append(tx, terminal), { isolationLevel: "RepeatableRead" })).id, commit.id);
    await assert.rejects(db.prisma.$transaction(tx => append(tx, { ...terminal, committed: false }), { isolationLevel: "RepeatableRead" }));
    const initial = await db.prisma.$transaction(tx => builder.load(tx, prepared.grantId));
    const next = await db.prisma.$transaction(tx => builder.load(tx, prepared.grantId, "1"));
    assert.equal(initial.projection.patients[0].firstName, "Test"); assert.equal(next.projection.patients[0].firstName, "Committed");
    const reader = createCloudCheckpointFeed({ database: db.prisma, signer: f.signer, buildSnapshot: builder, now: () => now });
    const request = (from = "0", overrides = {}) => ({ proof: signEnvelope({ kind: "CHECKPOINT_FEED_REQUEST", issuer: f.serverId,
      audience: "eopd-cloud", serverId: f.serverId, scopeId: f.scopeId, epoch: "1", from, requestNonce: randomSecret(), issuedAt: now, expiresAt: now + 30000, ...overrides }, f.appliance) });
    const input = request(), feed = await reader(input);
    const head = verifyEnvelope(feed.head, keys, { kind: "CLOUD_FEED_HEAD", scopeId: f.scopeId, from: "0", to: "1", requestNonce: input.proof.payload.requestNonce }, now);
    assert.equal(head.dataHash, hash(canonical({ checkpoints: feed.checkpoints, snapshots: feed.snapshots })));
    assert.deepEqual(feed.checkpoints.map(row => [row.payload.sequence, row.payload.committed]), [["0", false], ["1", true]]);
    assert.equal(feed.snapshots[0].manifest.payload.checkpoint, "1"); assert.equal(JSON.stringify(feed.checkpoints).includes("Committed"), false);
    await assert.rejects(reader(request("0", { scopeId: randomUUID() })));
    await assert.rejects(reader(request("0", { epoch: "2" })));
    await assert.rejects(reader(request("2")));
    await assert.rejects(reader(request("0", { issuedAt: now - 31000, expiresAt: now - 1 })));
    await db.prisma.user.update({ where: { id: f.ids.user }, data: { deletedAt: new Date(now) } });
    await db.prisma.$transaction(tx => append(tx, { ...terminal, intentId: randomUUID() }), { isolationLevel: "RepeatableRead" });
    const revoked = await reader(request("1"));
    assert.deepEqual(revoked.checkpoints[0].payload.changes, [{ kind: "REVOKE", grantId: prepared.grantId }]);
    assert.equal(revoked.snapshots.length, 0);
    await db.prisma.lanServer.update({ where: { id: f.serverId }, data: { revokedAt: new Date(now) } });
    await assert.rejects(reader(request()));
    assert.equal(await db.prisma.offlineDevice.count(), 1);
  } finally { await db.close(); }
});
