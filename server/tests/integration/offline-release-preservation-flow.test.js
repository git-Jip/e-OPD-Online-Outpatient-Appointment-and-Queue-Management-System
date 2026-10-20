import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { withOfflineTestDatabase } from "./support/offline-test-database.js";
import { preparationFixture, keyPair, proof } from "./support/offline-preparation-fixtures.js";
import { sampleRegistration } from "./support/offline-capture-fixtures.js";
import { createOfflineControllers } from "../../src/controllers/offlinePreparationController.js";
import { createOfflineCaptureService } from "../../src/services/offlineCaptureService.js";
import { applyOfflineRegistration } from "../../src/services/offlineRegistrationService.js";
import { createOfflineReviewService } from "../../src/services/offlineReviewService.js";
import { projectOfflineDataset } from "../../src/services/offlineSnapshotService.js";
import { offlineDigest } from "../../src/security/offlineGrantCrypto.js";
import { openOfflineDataKey } from "../../src/security/offlineRecoveryCrypto.js";
import { isOfflineClinicReleaseEnabled, offlineClinicReleaseSchema } from "../../src/config/offlineClinic.js";

const options = { applyCapture: true, applyPreparation: true, applyApplication: true };
const rejectsCode = (run, code) => assert.rejects(run, (error) => error.details?.code === code);

test("release is closed by default; disabling preparation preserves signed clinical and cash work", async () => {
  assert.equal(offlineClinicReleaseSchema.parse(undefined), "disabled");
  assert.equal(isOfflineClinicReleaseEnabled("disabled"), false);
  assert.equal(isOfflineClinicReleaseEnabled("enabled"), true);
  await withOfflineTestDatabase(async ({ database, rollbackApplication, rollbackPreparation }) => {
    const f = await preparationFixture(database, { projectDataset: projectOfflineDataset });
    const rate = await database.doctorServicePriceRule.create({ data: {
      doctorId: f.clinic.doctor.id, code: "OPD_SCHEDULE_CONSULTATION", category: "APPOINTMENT",
      name: "Synthetic consultation", amount: "750.25", createdById: f.auths.DOCTOR.userId,
      updatedById: f.auths.DOCTOR.userId,
    } });
    const prepared = {};
    for (const role of ["OPD_STAFF", "DOCTOR_SECRETARY", "DOCTOR"]) {
      const installation = await f.enroll(f.auths[role]);
      const pending = await f.prepare(installation);
      prepared[role] = { installation, pending, activation: await f.activate(installation, pending) };
    }
    f.setRelease(false);
    const controllers = createOfflineControllers({ database, keys: f.keys, clock: () => f.now,
      releaseEnabled: () => false, projectDataset: projectOfflineDataset });
    assert.equal(controllers.preparationAvailable(), false);
    const recoveryKid = f.keys.recovery.activeKid;
    const missingRecoveryKey = createOfflineControllers({ database, clock: () => f.now,
      releaseEnabled: () => true, projectDataset: projectOfflineDataset,
      keys: { ...f.keys, recovery: { ...f.keys.recovery, keys: { ...f.keys.recovery.keys,
        [recoveryKid]: { jwk: f.keys.recovery.keys[recoveryKid].jwk } } } } });
    assert.equal(missingRecoveryKey.preparationAvailable(), false);
    const secretary = prepared.DOCTOR_SECRETARY;
    await rejectsCode(controllers.deviceChallenge({ auth: secretary.installation.auth,
      body: { installationId: randomUUID(), publicKey: keyPair().publicKey.export({ format: "jwk" }) } }, { json() {} }), "OFFLINE_PREPARATION_DISABLED");
    await rejectsCode(controllers.prepare({ auth: secretary.installation.auth, body: secretary.pending.input }, { json() {} }), "OFFLINE_PREPARATION_DISABLED");
    const activationInput = { deviceId: secretary.installation.device.deviceId, manifestHash: secretary.pending.result.manifestHash,
      formatVersion: 1, encryptedSnapshotSaved: true, persistenceVerified: true };
    // A previously activated grant can still return its exact acknowledgement; no new authority is issued.
    const activationBody = { ...activationInput, signature: proof(secretary.installation.pair,
      { purpose: "eopd:offline:activate", preparationId: secretary.pending.result.preparationId, ...activationInput }) };
    let activationRetry;
    await controllers.activate({ auth: secretary.installation.auth, params: { preparationId: secretary.pending.result.preparationId },
      body: activationBody }, { json: (value) => { activationRetry = value; } });
    assert.deepEqual(activationRetry, secretary.activation);

    const capture = createOfflineCaptureService({ database, keys: f.keys, clock: () => f.now });
    const snapshot = { rateRuleId: rate.id, rateUpdatedAt: rate.updatedAt.toISOString(),
      rateAmountCentavos: 75025, lineItems: [], subtotalCentavos: 75025, discountCentavos: 5025,
      amountDueCentavos: 70000 };
    const actions = [
      ["OPD_STAFF", "patient.registration", { patient: { ...sampleRegistration().patient,
        firstName: "Unique Release", contactNumber: "09988887777" } }],
      ["DOCTOR", "diagnosis.draft", { doctorId: f.clinic.doctor.id, appointmentId: f.clinic.appointment.id,
        baseAppointmentUpdatedAt: f.clinic.appointment.updatedAt.toISOString(),
        baseDiagnosisHash: offlineDigest(f.clinic.appointment.diagnosis), diagnosis: "Preserved offline diagnosis" }],
      ["DOCTOR_SECRETARY", "cash.capture", { doctorId: f.clinic.doctor.id, billActionId: randomUUID(),
        existingPaymentId: null, billRevision: null, snapshot, amountCollectedCentavos: 70000,
        method: "CASH", collectedAt: f.now.toISOString(), paperReceiptReference: "PRESERVED-PAPER-001" }],
    ];
    const receipts = [];
    for (const [role, kind, payload] of actions) {
      const { installation, pending, activation } = prepared[role];
      const action = { deviceId: installation.device.deviceId, grantId: pending.result.grantId,
        actionId: randomUUID(), kind, formatVersion: 1, capturedAt: f.now.toISOString(), payload };
      const input = { ...action, grant: activation.grant,
        signature: proof(installation.pair, { purpose: "eopd:offline:action", action }) };
      const receipt = await capture.receive(installation.auth, input);
      assert.equal(receipt.canonicalApplied, false);
      assert.equal(receipt.terminal, false);
      assert.equal(receipt.state, "WAITING_DEPENDENCY");
      assert.deepEqual(await capture.status(installation.auth, { deviceId: action.deviceId, actionId: action.actionId }),
        Object.fromEntries(Object.entries(receipt).filter(([key]) => !["remainingWork", "retryAfterMs"].includes(key))));
      receipts.push({ role, input, receipt });
    }
    assert.equal(await database.offlineActionReceipt.count(), 3);
    assert.equal(await database.offlineApplicationWork.count(), 3);
    assert.equal(await database.offlineCashCapture.count(), 1);
    assert.equal(await database.offlineDiagnosisDraft.count(), 1);
    const review = createOfflineReviewService({ database, clock: () => f.now });
    assert.deepEqual((await review.list(f.auths.DOCTOR_SECRETARY)).pendingCash,
      { count: 1, amountCentavos: 70000 });
    await assert.rejects(rollbackApplication(), /preserve pending work/);
    await assert.rejects(rollbackPreparation(), /rollback refused/);

    const staff = receipts.find(({ role }) => role === "OPD_STAFF");
    const drain = createOfflineCaptureService({ database, keys: f.keys, clock: () => f.now,
      adapters: { "patient.registration": applyOfflineRegistration } });
    const applied = await drain.receive(prepared.OPD_STAFF.installation.auth, staff.input);
    assert.equal(applied.state, "APPLIED");
    assert.ok(applied.canonical.patientId);
    assert.equal((await drain.receive(prepared.OPD_STAFF.installation.auth, staff.input)).canonical.patientId,
      applied.canonical.patientId);
    assert.equal((await review.list(f.auths.DOCTOR_SECRETARY)).pendingCash.count, 1);

    f.setTime(new Date("2026-10-19T09:00:00Z"));
    const cash = receipts.find(({ role }) => role === "DOCTOR_SECRETARY");
    assert.equal((await capture.receive(secretary.installation.auth, cash.input)).receiptId, cash.receipt.receiptId);
    await database.userMfaSession.update({ where: { userId_clerkSessionId: {
      userId: secretary.installation.auth.userId, clerkSessionId: secretary.installation.auth.clerkSessionId,
    } }, data: { stepUpAt: new Date("2026-10-19T09:00:00Z") } });
    const responseKey = keyPair();
    const challenge = await f.recovery.challenge(secretary.installation.auth, secretary.installation.vaultId, {
      deviceId: secretary.installation.device.deviceId, grantId: secretary.pending.result.grantId,
      responsePublicKey: responseKey.publicKey.export({ format: "jwk" }),
    });
    const recovered = await f.recovery.recover(secretary.installation.auth, secretary.installation.vaultId,
      { challengeId: challenge.challengeId, signature: proof(secretary.installation.pair, challenge) });
    assert.equal(recovered.drainOnly, true);
    assert.deepEqual(openOfflineDataKey(recovered.sealedKey, { keys: { [challenge.challengeId]: responseKey } }, recovered.binding),
      secretary.installation.dataKey);
    assert.equal(await database.offlineActionReceipt.count(), 3);
    assert.equal(await database.offlineCashCapture.count(), 1);
  }, options);
});
