import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { withOfflineTestDatabase } from "./support/offline-test-database.js";
import { preparationFixture, proof } from "./support/offline-preparation-fixtures.js";
import { projectOfflineDataset } from "../../src/services/offlineSnapshotService.js";
import { createOfflineCaptureService } from "../../src/services/offlineCaptureService.js";
import { applyOfflineRegistration, getOfflineRegistrationReview, resolveOfflineRegistration } from "../../src/services/offlineRegistrationService.js";
import { sampleRegistration } from "./support/offline-capture-fixtures.js";
import { hashOfflinePayload } from "../../src/security/offlineReceiptPolicy.js";

const options = { applyCapture: true, applyPreparation: true, applyApplication: true };
const rejectsCode = (run, code) => assert.rejects(run, (error) => error.details?.code === code);

async function fixture(database) {
  const f = await preparationFixture(database, { projectDataset: projectOfflineDataset });
  const installed = await f.enroll(f.auths.OPD_STAFF);
  const prepared = await f.prepare(installed);
  const activated = await f.activate(installed, prepared);
  const service = createOfflineCaptureService({ database, keys: f.keys, clock: () => f.now,
    adapters: { "patient.registration": applyOfflineRegistration } });
  const body = (payload, actionId = randomUUID()) => {
    const action = { deviceId: installed.device.deviceId, grantId: prepared.result.grantId,
      actionId, kind: "patient.registration", formatVersion: 1, capturedAt: f.now.toISOString(), payload };
    return { ...action, grant: activated.grant,
      signature: proof(installed.pair, { purpose: "eopd:offline:action", action }) };
  };
  return { ...f, installed, prepared, activated, service, body };
}

async function canonicalCounts(database) {
  const [patients, appointments, entries, invitations] = await Promise.all([
    database.patient.count(), database.appointment.count(), database.queue.count(),
    database.patientAccountPairing.count(),
  ]);
  return { patients, appointments, entries, invitations };
}

test("an authorized registration creates only one patient shell and retains the signed draft", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const payload = { patient: { ...sampleRegistration().patient, firstName: "  Unique Offline  ", contactNumber: "09988887777" } };
    const input = f.body(payload);
    const before = await canonicalCounts(database);
    const first = await f.service.receive(f.auths.OPD_STAFF, input);
    assert.equal(first.state, "APPLIED");
    assert.equal(first.canonicalApplied, true);
    assert.ok(first.canonical.patientId);
    assert.deepEqual(await canonicalCounts(database), { ...before, patients: before.patients + 1 });
    const patient = await database.patient.findUniqueOrThrow({ where: { id: first.canonical.patientId }, include: { user: true } });
    assert.equal(patient.user.accountOrigin, "STAFF_REGISTERED");
    assert.equal(patient.user.firebaseUid, null);
    const receipt = await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: first.receiptId } });
    assert.equal(receipt.payloadHash, hashOfflinePayload(payload));
    assert.deepEqual((await database.offlinePatientRegistrationDraft.findUniqueOrThrow({ where: { receiptId: receipt.id } })).patient, payload.patient);
    assert.equal(await database.auditTrail.count({ where: { action: "OFFLINE_ACTION_APPLIED", entityId: receipt.id } }), 1);
    const retry = await f.service.receive(f.auths.OPD_STAFF, input);
    assert.equal(retry.canonical.patientId, first.canonical.patientId);
    assert.deepEqual(await canonicalCounts(database), { ...before, patients: before.patients + 1 });
    await assert.rejects(f.service.receive(f.auths.OPD_STAFF, f.body({ patient: { ...payload.patient, appointmentId: randomUUID() } })));
    await rejectsCode(f.service.receive(f.auths.DOCTOR_SECRETARY, f.body(payload)), "OFFLINE_DEVICE_UNAVAILABLE");
    await database.doctorServicePriceRule.create({ data: { doctorId: f.clinic.doctor.id,
      code: "OPD_SCHEDULE_CONSULTATION", category: "APPOINTMENT", name: "Synthetic consultation",
      amount: "750.25", createdById: f.auths.DOCTOR.userId, updatedById: f.auths.DOCTOR.userId } });
    for (const role of ["DOCTOR", "DOCTOR_SECRETARY"]) {
      const other = await f.enroll(f.auths[role]);
      const otherPrepared = await f.prepare(other);
      const otherActivated = await f.activate(other, otherPrepared);
      const action = { deviceId: other.device.deviceId, grantId: otherPrepared.result.grantId,
        actionId: randomUUID(), kind: "patient.registration", formatVersion: 1,
        capturedAt: f.now.toISOString(), payload };
      await rejectsCode(f.service.receive(f.auths[role], { ...action, grant: otherActivated.grant,
        signature: proof(other.pair, { purpose: "eopd:offline:action", action }) }), "OFFLINE_ACTION_NOT_ALLOWED");
    }
    assert.deepEqual(await canonicalCounts(database), { ...before, patients: before.patients + 1 });
  }, options);
});

test("duplicate draft remains reviewable; selecting an existing patient is terminal and attributable", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const payload = { patient: { ...sampleRegistration().patient, firstName: "Test", lastName: "Patient" } };
    const input = f.body(payload);
    const before = await canonicalCounts(database);
    const first = await f.service.receive(f.auths.OPD_STAFF, input);
    assert.equal(first.state, "NEEDS_REVIEW");
    assert.equal(first.reasonCode, "OFFLINE_REGISTRATION_DUPLICATE");
    assert.equal(first.canonical.patientId, null);
    assert.deepEqual(await canonicalCounts(database), before);
    const identity = { deviceId: input.deviceId, actionId: input.actionId };
    const review = await getOfflineRegistrationReview(database, f.auths.OPD_STAFF, identity, { clock: () => f.now });
    assert.ok(review.candidates.some((candidate) => candidate.patientId === f.clinic.patient.id));
    assert.deepEqual(Object.keys(review.candidates[0]).sort(), ["patientId", "name", "dateOfBirth", "contactNumberSuffix"].sort());
    await rejectsCode(getOfflineRegistrationReview(database, f.auths.DOCTOR, identity, { clock: () => f.now }), "OFFLINE_REGISTRATION_REVIEW_FORBIDDEN");
    const request = { ...identity, resolution: { decision: "EXISTING_PATIENT", existingPatientId: f.clinic.patient.id } };
    const resolved = await resolveOfflineRegistration(database, f.auths.OPD_STAFF, request, { clock: () => f.now });
    assert.equal(resolved.state, "RESOLVED");
    assert.equal(resolved.canonicalPatientId, f.clinic.patient.id);
    assert.deepEqual(await canonicalCounts(database), before);
    assert.deepEqual(await resolveOfflineRegistration(database, f.auths.OPD_STAFF, request, { clock: () => f.now }), resolved);
    await rejectsCode(resolveOfflineRegistration(database, f.auths.OPD_STAFF,
      { ...identity, resolution: { decision: "DIFFERENT_PERSON" } }, { clock: () => f.now }), "OFFLINE_RECEIPT_STATE_CONFLICT");
    assert.equal(await database.auditTrail.count({ where: { action: "OFFLINE_ACTION_RESOLVED", entityId: first.receiptId,
      actorUserId: f.auths.OPD_STAFF.userId } }), 1);
    const receipt = await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: first.receiptId } });
    assert.equal(receipt.payloadHash, hashOfflinePayload(payload));
    assert.deepEqual((await database.offlinePatientRegistrationDraft.findUniqueOrThrow({ where: { receiptId: receipt.id } })).patient, payload.patient);
    assert.equal((await f.service.receive(f.auths.OPD_STAFF, input)).state, "RESOLVED");
  }, options);
});

test("explicit different-person decision creates one attributable patient without a visit or account link", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const input = f.body({ patient: { ...sampleRegistration().patient, firstName: "Test", lastName: "Patient" } });
    const first = await f.service.receive(f.auths.OPD_STAFF, input);
    assert.equal(first.state, "NEEDS_REVIEW");
    const before = await canonicalCounts(database);
    const request = { deviceId: input.deviceId, actionId: input.actionId, resolution: { decision: "DIFFERENT_PERSON" } };
    const resolved = await resolveOfflineRegistration(database, f.auths.OPD_STAFF, request, { clock: () => f.now });
    assert.equal(resolved.state, "RESOLVED");
    assert.notEqual(resolved.canonicalPatientId, f.clinic.patient.id);
    assert.deepEqual(await canonicalCounts(database), { ...before, patients: before.patients + 1 });
    assert.deepEqual(await resolveOfflineRegistration(database, f.auths.OPD_STAFF, request, { clock: () => f.now }), resolved);
    assert.equal(await database.auditTrail.count({ where: { action: "WALK_IN_DUPLICATE_OVERRIDDEN", entityId: resolved.canonicalPatientId,
      actorUserId: f.auths.OPD_STAFF.userId } }), 1);
    assert.deepEqual(await canonicalCounts(database), { ...before, patients: before.patients + 1 });
  }, options);
});

test("review refuses stale selections and changed authority while preserving the original draft", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const payload = { patient: { ...sampleRegistration().patient, firstName: "Test", lastName: "Patient" } };
    const input = f.body(payload);
    const first = await f.service.receive(f.auths.OPD_STAFF, input);
    assert.equal(first.state, "NEEDS_REVIEW");
    const identity = { deviceId: input.deviceId, actionId: input.actionId };
    await rejectsCode(resolveOfflineRegistration(database, f.auths.OPD_STAFF,
      { ...identity, resolution: { decision: "EXISTING_PATIENT", existingPatientId: randomUUID() } },
      { clock: () => f.now }), "OFFLINE_REGISTRATION_CANDIDATE_STALE");
    assert.equal((await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: first.receiptId } })).state, "NEEDS_REVIEW");

    await assert.rejects(database.offlinePatientRegistrationDraft.update({ where: { receiptId: first.receiptId },
      data: { patient: { ...payload.patient, firstName: "Altered" } } }));
    assert.deepEqual((await database.offlinePatientRegistrationDraft.findUniqueOrThrow({ where: { receiptId: first.receiptId } })).patient, payload.patient);
    assert.equal((await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: first.receiptId } })).payloadHash, hashOfflinePayload(payload));

    await database.offlineAccessGrant.update({ where: { id: first.grantId },
      data: { revokedAt: f.now, revocationReason: "TEST_REVOKED" } });
    await rejectsCode(getOfflineRegistrationReview(database, f.auths.OPD_STAFF, identity, { clock: () => f.now }),
      "OFFLINE_APPLICATION_AUTHORITY_CHANGED");
    await rejectsCode(resolveOfflineRegistration(database, f.auths.OPD_STAFF,
      { ...identity, resolution: { decision: "DIFFERENT_PERSON" } }, { clock: () => f.now }),
    "OFFLINE_APPLICATION_AUTHORITY_CHANGED");
    assert.equal((await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: first.receiptId } })).state, "NEEDS_REVIEW");
  }, options);
});

test("concurrent distinct action IDs with matching demographics create at most one unreviewed patient", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const payload = { patient: { ...sampleRegistration().patient, firstName: "Concurrent Offline", contactNumber: "09988886666" } };
    const before = await canonicalCounts(database);
    const inputs = [f.body(payload), f.body(payload)];
    const results = await Promise.all(inputs.map((input) => f.service.receive(f.auths.OPD_STAFF, input)));
    assert.deepEqual(results.map((result) => result.state).sort(), ["APPLIED", "NEEDS_REVIEW"]);
    assert.deepEqual(await canonicalCounts(database), { ...before, patients: before.patients + 1 });
    for (let index = 0; index < inputs.length; index++) {
      const retry = await f.service.receive(f.auths.OPD_STAFF, inputs[index]);
      assert.equal(retry.receiptId, results[index].receiptId);
      assert.equal(retry.state, results[index].state);
    }
    assert.deepEqual(await canonicalCounts(database), { ...before, patients: before.patients + 1 });
  }, options);
});
