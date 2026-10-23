import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createCloudAccess } from "../../src/clinic-outage/access.js";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { accessFixture, deviceSign } from "./support/lan-access-fixtures.js";
import { hash, canonical, signEnvelope, verifyEnvelope } from "../../src/lan/security/envelopes.js";

test("cloud preparation requires current personnel/doctor/MFA and consumes a bound handoff exactly once", async () => {
  const db = await createCloudTestDatabase();
  try {
    const now = Date.now(), f = await accessFixture(db, now);
    const minimal = { synthetic: true }, manifestHash = hash(canonical(minimal));
    const buildSnapshot = async () => ({ manifestHash, persist: async () => {} });
    buildSnapshot.load = async () => minimal;
    let liveChecks = 0;
    const service = createCloudAccess({ database: db.prisma, signer: f.signer, buildSnapshot,
      liveSession: async actor => { assert.equal(actor.clerkSessionId, f.session); liveChecks++; }, now: () => now });
    await assert.rejects(service.prepare({ ...f.prepare, actorId: f.ids.patientUser }));
    const wrongDoctor = signEnvelope({ ...f.challenge.payload, doctorId: randomUUID() }, f.appliance);
    await assert.rejects(service.prepare({ ...f.prepare, challenge: wrongDoctor, deviceProof: deviceSign(f.device, wrongDoctor.payload) }));
    await db.client.query('UPDATE "UserMfaSession" SET "stepUpAt" = $1', [new Date(now - 600000).toISOString()]);
    await assert.rejects(service.prepare(f.prepare));
    await db.client.query('UPDATE "UserMfaSession" SET "stepUpAt" = $1', [new Date(now).toISOString()]);
    const prepared = await service.prepare(f.prepare);
    await assert.rejects(service.prepare(f.prepare)); // Same preparation challenge cannot issue another grant.
    const access = await db.prisma.lanPreparationAccess.findUnique({ where: { preparationId: prepared.grantId } });
    assert.equal(access.handoffHash, hash(prepared.code));
    assert.equal(JSON.stringify(access).includes(prepared.code), false);
    const cap = verifyEnvelope(access.capability, new Map([[f.signer.keyId, f.signer]]), {
      kind: "STAFF_CAPABILITY", audience: "https://clinic.test", userId: f.ids.user, deviceId: f.deviceId,
    }, now);
    assert.equal(cap.accessOnly, true);
    assert.equal(cap.manifestHash, manifestHash);
    const request = f.redeem(prepared.code);
    await assert.rejects(service.redeem({ ...request, deviceProof: "invalid" }));
    const outcomes = await Promise.allSettled([service.redeem(request), service.redeem(request)]);
    assert.equal(outcomes.filter(result => result.status === "fulfilled").length, 1);
    assert.ok(liveChecks >= 2);
    assert.equal(await db.prisma.lanPreparation.count(), 1);
    assert.equal(await db.prisma.appointment.count(), 1);
    assert.equal((await db.prisma.appointment.findUnique({ where: { id: f.ids.appointment } })).status, "PENDING");
    await assert.rejects(db.prisma.lanPreparationAccess.delete({ where: { preparationId: prepared.grantId } }));
  } finally { await db.close(); }
});

test("async validation cannot revive expired appliance/challenge proof or consume its handoff", async () => {
  const db = await createCloudTestDatabase();
  try {
    let now = Date.now();
    const f = await accessFixture(db, now);
    const builder = async () => ({ manifestHash: "a".repeat(64), persist: async () => {} });
    builder.load = async () => ({ synthetic: true });
    const service = createCloudAccess({ database: db.prisma, signer: f.signer, buildSnapshot: builder,
      now: () => now, liveSession: async () => { now += 31000; } });
    const prepared = await service.prepare(f.prepare);
    await assert.rejects(service.redeem(f.redeem(prepared.code)), /signed envelope/);
    assert.equal((await db.prisma.lanPreparationAccess.findUnique({ where: { preparationId: prepared.grantId } })).consumedAt, null);
    const later = { ...f.prepare, challenge: signEnvelope({ ...f.challenge.payload, id: randomUUID(), issuedAt: now, expiresAt: now + 120000 }, f.appliance) };
    later.deviceProof = deviceSign(f.device, later.challenge.payload);
    const slowBuilder = async () => { now += 121000; return { manifestHash: "a".repeat(64), persist: async () => {} }; };
    const slow = createCloudAccess({ database: db.prisma, signer: f.signer, buildSnapshot: slowBuilder, now: () => now });
    await assert.rejects(slow.prepare(later), /signed envelope/);
    assert.equal(await db.prisma.lanPreparation.count(), 1);
  } finally { await db.close(); }
});
