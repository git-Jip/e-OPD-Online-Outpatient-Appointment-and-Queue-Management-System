import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { createLocalTestDatabase } from "./support/lan-local-database.js";
import { accessFixture, deviceSign } from "./support/lan-access-fixtures.js";
import { createCloudAccess } from "../../src/clinic-outage/access.js";
import { createSnapshotProvider } from "../../src/clinic-outage/snapshotProvider.js";
import { createLocalAccess } from "../../src/lan/security/access.js";
import { createSnapshotStore } from "../../src/lan/preparation/store.js";
import { canonical, hash, signEnvelope } from "../../src/lan/security/envelopes.js";

test("real prepared handoff atomically imports encrypted facts/grant/session; invalid imports and pending work retain evidence", async () => {
  const cloud = await createCloudTestDatabase(), local = await createLocalTestDatabase();
  try {
    const now = Date.now(), f = await accessFixture(cloud, now), clock = { now: () => ({ earliest: now, latest: now + 1 }), anchor() {} };
    const clinicDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(now);
    await cloud.client.query('UPDATE "Appointment" SET status=\'CONFIRMED\', "appointmentDate"=$1 WHERE id=$2', [clinicDay, f.ids.appointment]);
    await cloud.client.query('UPDATE "QueueSession" SET "queueDate"=$1 WHERE id=$2', [clinicDay, f.ids.session]);
    const storage = { activeKeyId: "test-storage", keys: new Map([["test-storage", randomBytes(32)]]) }, cloudKeys = new Map([[f.signer.keyId, f.signer]]);
    const identity = { id: f.serverId, origin: "https://clinic.test", signer: f.appliance };
    const store = createSnapshotStore({ identity, cloudKeys, storage, clock });
    const provider = createSnapshotProvider({ signer: f.signer, storage });
    const cloudService = createCloudAccess({ database: cloud.prisma, signer: f.signer, buildSnapshot: provider, liveSession: async () => {}, now: () => now });
    const access = createLocalAccess({ database: local.prisma, identity, cloudKeys, clock, wall: () => now, exchange: input => cloudService.redeem(input),
      importSnapshot: (tx, snapshot, cap) => store.importInitial(tx, snapshot, cap) });
    const challenge = await access.challenge({ deviceId: f.deviceId, doctorId: f.ids.doctor, publicKey: f.publicKey });
    const prepared = await cloudService.prepare({ ...f.prepare, challenge, deviceProof: deviceSign(f.device, challenge.payload) });
    const cap = (await cloud.prisma.lanPreparationAccess.findUnique({ where: { preparationId: prepared.grantId } })).capability.payload;
    const snapshot = await cloud.prisma.$transaction(tx => provider.load(tx, prepared.grantId));
    const otherPatient = { ...snapshot.projection.patients[0], id: randomUUID() };
    const inconsistent = { ...snapshot.projection, patients: [...snapshot.projection.patients, otherPatient].sort((a, b) => a.id.localeCompare(b.id)),
      selectedPatientIds: [...snapshot.projection.selectedPatientIds, otherPatient.id].sort(),
      queues: snapshot.projection.queues.map(row => ({ ...row, patientId: otherPatient.id })) };
    const inconsistentManifest = signEnvelope({ ...snapshot.manifest.payload, selectedPatientIds: inconsistent.selectedPatientIds, dataHash: hash(canonical(inconsistent)) }, f.signer);
    await assert.rejects(local.prisma.$transaction(tx => store.importInitial(tx, { manifest: inconsistentManifest, projection: inconsistent },
      { ...cap, manifestHash: hash(canonical(inconsistentManifest)) })), /cross their authorized/);
    await assert.rejects(local.prisma.$transaction(tx => store.importInitial(tx, { ...snapshot,
      projection: { ...snapshot.projection, password: "must-reject-extra-field" } }, cap)));
    await assert.rejects(local.prisma.$transaction(async tx => { await store.importInitial(tx, snapshot, cap); throw new Error("power loss before commit"); }), /power loss before commit/);
    await assert.rejects(local.prisma.$transaction(tx => store.importInitial(tx, snapshot, cap))); // Deferred FK rejects a snapshot without its grant at commit.
    assert.equal(await local.prisma.localScope.count(), 0); assert.equal(await local.prisma.localPreparedSnapshot.count(), 0);
    const deviceProof = deviceSign(f.device, { kind: "REDEEM_DEVICE", codeHash: hash(prepared.code), challengeHash: hash(canonical(challenge)), serverId: f.serverId });
    const session = await access.redeem({ challengeId: challenge.payload.id, code: prepared.code, deviceProof });
    assert.equal(session.userId, f.ids.user); assert.equal(await local.prisma.localGrant.count(), 1);
    const stored = await local.prisma.localPreparedSnapshot.findFirst();
    assert.equal(Buffer.from(stored.encryptedPayload).includes(Buffer.from("firstName")), false);
    const authorize = async work => {
      const nonce = await access.nonce({ token: session.token, csrf: session.csrf, method: "POST", path: "/api/lan/v1/preparation/status", bodyHash: hash("null") });
      return access.authorize({ token: session.token, csrf: session.csrf, ...nonce,
        signature: deviceSign(f.device, { kind: "LOCAL_REQUEST", protocolVersion: 1, ...nonce }) }, work);
    };
    const status = await authorize((current, tx) => store.status(current, tx));
    assert.equal(status.writeReady, false); assert.ok(status.blockers.includes("CLOUD_FENCE_NOT_IMPLEMENTED"));
    assert.equal(JSON.stringify(status).includes("firstName"), false);
    await local.prisma.$disconnect(); // Committed prepared facts survive a new connection.
    assert.deepEqual(await local.prisma.$transaction(tx => store.load(tx, prepared.grantId, "0")), snapshot);
    const changed = { ...snapshot, manifest: signEnvelope({ ...snapshot.manifest.payload, doctorId: randomUUID() }, f.signer) };
    await assert.rejects(local.prisma.$transaction(tx => store.importInitial(tx, changed, cap)));
    await local.prisma.localOperation.create({ data: { id: randomUUID(), scopeId: cap.scopeId, epoch: 1n, grantId: cap.grantId,
      sequence: 1n, kind: "SYNTHETIC", payloadHash: "a".repeat(64), encryptedPayload: Buffer.alloc(28), keyId: "test-storage", capturedAt: new Date(now) } });
    await assert.rejects(local.prisma.$transaction(tx => store.importInitial(tx, snapshot, cap)), /pending evidence/);
    assert.equal(await local.prisma.localOperation.count(), 1); assert.equal(await local.prisma.localPreparedSnapshot.count(), 1);
    assert.equal(await local.prisma.localAccessSession.count(), 1);
  } finally { await local.close(); await cloud.close(); }
});
