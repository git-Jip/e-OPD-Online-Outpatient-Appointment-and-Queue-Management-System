import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { withOfflineTestDatabase } from "./support/offline-test-database.js";
import { preparationFixture, proof } from "./support/offline-preparation-fixtures.js";
import { projectOfflineDataset } from "../../src/services/offlineSnapshotService.js";
import { createOfflineCaptureService } from "../../src/services/offlineCaptureService.js";
import { applyOfflineRegistration, resolveOfflineRegistration } from "../../src/services/offlineRegistrationService.js";
import { createOfflineReviewService } from "../../src/services/offlineReviewService.js";
import { sampleRegistration } from "./support/offline-capture-fixtures.js";
import { receiveOfflineAction, transitionOfflineActionReceipt } from "../../src/services/offlineActionReceiptService.js";
import { resolveOfflineDomainReview } from "../../src/services/offlineDomainReviewService.js";
import { offlineDigest } from "../../src/security/offlineGrantCrypto.js";

const options = { applyCapture: true, applyPreparation: true, applyApplication: true };
const fails = (call, code) => assert.rejects(call, (error) => error.details?.code === code);

async function stagedReview(database, f, installed, prepared, kind, payload) {
  const input = { userId: installed.auth.userId, deviceId: installed.device.deviceId,
    grantId: prepared.result.grantId, actionId: randomUUID(), kind, formatVersion: 1,
    capturedAt: f.now.toISOString(), payload };
  const receipt = await receiveOfflineAction(database, input, { now: f.now });
  await transitionOfflineActionReceipt(database, { userId: input.userId, deviceId: input.deviceId,
    actionId: input.actionId, actorUserId: input.userId, state: "NEEDS_REVIEW",
    reasonCode: "OFFLINE_REVIEW_TEST_CONFLICT", now: new Date(f.now.getTime() + 60_000) });
  return database.offlineActionReceipt.findUniqueOrThrow({ where: { id: receipt.id } });
}

function decisionInput(receipt, decision) {
  return { deviceId: receipt.deviceId, actionId: receipt.actionId, resolutionId: randomUUID(),
    expectedReceiptUpdatedAt: receipt.updatedAt.toISOString(), decision };
}

test("review list and detail are bounded to the original account and current role", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await preparationFixture(database, { projectDataset: projectOfflineDataset });
    const installed = await f.enroll(f.auths.OPD_STAFF);
    const prepared = await f.prepare(installed);
    const activated = await f.activate(installed, prepared);
    const action = { deviceId: installed.device.deviceId, grantId: prepared.result.grantId,
      actionId: randomUUID(), kind: "patient.registration", formatVersion: 1,
      capturedAt: f.now.toISOString(), payload: { patient: { ...sampleRegistration().patient,
        firstName: "Test", lastName: "Patient" } } };
    const capture = createOfflineCaptureService({ database, keys: f.keys, clock: () => f.now,
      adapters: { "patient.registration": applyOfflineRegistration } });
    const saved = await capture.receive(f.auths.OPD_STAFF, { ...action, grant: activated.grant,
      signature: proof(installed.pair, { purpose: "eopd:offline:action", action }) });
    assert.equal(saved.state, "NEEDS_REVIEW");
    const review = createOfflineReviewService({ database, clock: () => f.now });
    const staffPage = await review.list(f.auths.OPD_STAFF, { limit: "1" });
    assert.equal(staffPage.items.length, 1);
    assert.equal(staffPage.items[0].actionId, action.actionId);
    assert.equal(staffPage.items[0].responsibleRole, "OPD_STAFF");
    const detail = await review.detail(f.auths.OPD_STAFF, { deviceId: action.deviceId, actionId: action.actionId });
    assert.equal(detail.state, "NEEDS_REVIEW");
    assert.equal(detail.original.patient.firstName, action.payload.patient.firstName);
    assert.ok(detail.current.candidates.some((candidate) => candidate.patientId === f.clinic.patient.id));
    assert.deepEqual((await review.list(f.auths.DOCTOR)).items, []);
    await assert.rejects(() => review.detail(f.auths.DOCTOR,
      { deviceId: action.deviceId, actionId: action.actionId }), (error) => error.statusCode === 404);
    await assert.rejects(() => review.list(f.auths.OPD_STAFF, { cursor: randomUUID() }),
      (error) => error.statusCode === 404);
  }, options);
});

test("typed duplicate resolution requires the reviewed version and stable identity", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await preparationFixture(database, { projectDataset: projectOfflineDataset });
    const installed = await f.enroll(f.auths.OPD_STAFF);
    const prepared = await f.prepare(installed);
    const activated = await f.activate(installed, prepared);
    const action = { deviceId: installed.device.deviceId, grantId: prepared.result.grantId,
      actionId: randomUUID(), kind: "patient.registration", formatVersion: 1,
      capturedAt: f.now.toISOString(), payload: { patient: { ...sampleRegistration().patient,
        firstName: "Test", lastName: "Patient" } } };
    const capture = createOfflineCaptureService({ database, keys: f.keys, clock: () => f.now,
      adapters: { "patient.registration": applyOfflineRegistration } });
    const saved = await capture.receive(f.auths.OPD_STAFF, { ...action, grant: activated.grant,
      signature: proof(installed.pair, { purpose: "eopd:offline:action", action }) });
    assert.equal(saved.state, "NEEDS_REVIEW");
    const review = createOfflineReviewService({ database, clock: () => f.now });
    const detail = await review.detail(f.auths.OPD_STAFF, { deviceId: action.deviceId, actionId: action.actionId });
    const input = { deviceId: action.deviceId, actionId: action.actionId, resolutionId: randomUUID(),
      expectedReceiptUpdatedAt: detail.updatedAt, resolution: {
        decision: "EXISTING_PATIENT", existingPatientId: f.clinic.patient.id } };
    await assert.rejects(() => resolveOfflineRegistration(database, f.auths.OPD_STAFF,
      { ...input, expectedReceiptUpdatedAt: "2020-01-01T00:00:00.000Z" }, { clock: () => f.now }),
    (error) => error.details?.code === "OFFLINE_REVIEW_VERSION_CHANGED");
    const first = await resolveOfflineRegistration(database, f.auths.OPD_STAFF, input, { clock: () => f.now });
    assert.equal(first.canonicalPatientId, f.clinic.patient.id);
    assert.deepEqual(await resolveOfflineRegistration(database, f.auths.OPD_STAFF, input,
      { clock: () => f.now }), first);
    await assert.rejects(() => resolveOfflineRegistration(database, f.auths.OPD_STAFF,
      { ...input, resolutionId: randomUUID() }, { clock: () => f.now }),
    (error) => error.details?.code === "OFFLINE_RECEIPT_STATE_CONFLICT");
    assert.equal(await database.auditTrail.count({ where: {
      action: "OFFLINE_REGISTRATION_DECISION", entityId: saved.receiptId } }), 1);
  }, options);
});

test("doctor retains a current official diagnosis only at the reviewed visit version", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await preparationFixture(database, { projectDataset: projectOfflineDataset });
    const installed = await f.enroll(f.auths.DOCTOR);
    const prepared = await f.prepare(installed);
    await f.activate(installed, prepared);
    const receipt = await stagedReview(database, f, installed, prepared, "diagnosis.draft", {
      doctorId: f.clinic.doctor.id, appointmentId: f.clinic.appointment.id,
      baseAppointmentUpdatedAt: f.clinic.appointment.updatedAt.toISOString(),
      baseDiagnosisHash: offlineDigest(f.clinic.appointment.diagnosis), diagnosis: "Offline conflicting diagnosis",
    });
    const review = createOfflineReviewService({ database, clock: () => new Date(f.now.getTime() + 120_000) });
    const detail = await review.detail(f.auths.DOCTOR, { deviceId: receipt.deviceId, actionId: receipt.actionId });
    const input = decisionInput(receipt, { type: "KEEP_CURRENT_DIAGNOSIS",
      expectedAppointmentUpdatedAt: detail.current.updatedAt });
    const clock = () => new Date(f.now.getTime() + 120_000);
    await fails(() => resolveOfflineDomainReview(database, f.auths.DOCTOR_SECRETARY, input, { clock }),
      "OFFLINE_REVIEW_ROLE_FORBIDDEN");
    await fails(() => resolveOfflineDomainReview(database, f.auths.DOCTOR, { ...input,
      decision: { ...input.decision, expectedAppointmentUpdatedAt: "2020-01-01T00:00:00.000Z" } }, { clock }),
    "OFFLINE_REVIEW_DIAGNOSIS_CHANGED");
    const result = await resolveOfflineDomainReview(database, f.auths.DOCTOR, input, { clock });
    assert.equal(result.canonicalAppointmentId, f.clinic.appointment.id);
    assert.equal(result.state, "RESOLVED");
    assert.deepEqual(await resolveOfflineDomainReview(database, f.auths.DOCTOR, input, { clock }), result);
    await fails(() => resolveOfflineDomainReview(database, f.auths.DOCTOR,
      { ...input, resolutionId: randomUUID() }, { clock }), "OFFLINE_RECEIPT_STATE_CONFLICT");
    await fails(() => resolveOfflineDomainReview(database, f.auths.DOCTOR,
      { ...input, decision: { ...input.decision, expectedAppointmentUpdatedAt: "2020-01-01T00:00:00.000Z" } },
      { clock }), "OFFLINE_RECEIPT_STATE_CONFLICT");
    assert.equal((await database.appointment.findUniqueOrThrow({ where: { id: f.clinic.appointment.id } })).diagnosis,
      f.clinic.appointment.diagnosis);
    assert.equal(await database.auditTrail.count({ where: { entityId: receipt.id,
      action: "OFFLINE_DOMAIN_REVIEW_DECISION" } }), 1);
  }, options);
});

test("secretary retains a posted bill and matches cash only to an exact verified payment", async () => {
  await withOfflineTestDatabase(async ({ database, sql }) => {
    const f = await preparationFixture(database, { projectDataset: projectOfflineDataset });
    await database.appointment.update({ where: { id: f.clinic.appointment.id }, data: {
      status: "COMPLETED", completedAt: f.now } });
    await database.queue.update({ where: { id: f.clinic.entry.id }, data: { status: "COMPLETED", completedAt: f.now } });
    const rate = await database.doctorServicePriceRule.create({ data: { doctorId: f.clinic.doctor.id,
      code: "OPD_SCHEDULE_CONSULTATION", category: "APPOINTMENT", name: "Prepared consultation",
      amount: "750.25", createdById: f.auths.DOCTOR.userId, updatedById: f.auths.DOCTOR.userId } });
    await database.paymentRecord.update({ where: { id: f.clinic.payment.id }, data: {
      lineItems: { create: [{ label: "Prepared consultation", amount: "750.25", sortOrder: 0 }] } } });
    const installed = await f.enroll(f.auths.DOCTOR_SECRETARY);
    const prepared = await f.prepare(installed);
    await f.activate(installed, prepared);
    const visit = prepared.result.dataset.sections.visits.find((row) => row.id === f.clinic.appointment.id);
    const snapshot = { ...visit.bill.captureSnapshot, rateRuleId: rate.id,
      rateUpdatedAt: rate.updatedAt.toISOString() };
    const bill = await stagedReview(database, f, installed, prepared, "bill.draft", {
      doctorId: f.clinic.doctor.id, appointmentId: f.clinic.appointment.id,
      historyActionId: null, snapshot });
    const clock = () => new Date(f.now.getTime() + 120_000);
    const review = createOfflineReviewService({ database, clock });
    const billDetail = await review.detail(f.auths.DOCTOR_SECRETARY,
      { deviceId: bill.deviceId, actionId: bill.actionId });
    assert.equal(billDetail.current.payment.id, f.clinic.payment.id);
    const billInput = decisionInput(bill, { type: "KEEP_CURRENT_BILL", paymentId: f.clinic.payment.id,
      expectedPaymentUpdatedAt: billDetail.current.payment.updatedAt });
    await fails(() => resolveOfflineDomainReview(database, f.auths.DOCTOR_SECRETARY,
      { ...billInput, decision: { ...billInput.decision, paymentId: randomUUID() } }, { clock }),
    "OFFLINE_REVIEW_PAYMENT_CHANGED");
    assert.equal((await resolveOfflineDomainReview(database, f.auths.DOCTOR_SECRETARY, billInput,
      { clock })).canonicalPaymentId, f.clinic.payment.id);

    const cash = await stagedReview(database, f, installed, prepared, "cash.capture", {
      doctorId: f.clinic.doctor.id, existingPaymentId: f.clinic.payment.id, billActionId: null,
      billRevision: visit.bill.billRevision, snapshot: visit.bill.captureSnapshot,
      amountCollectedCentavos: 70000, method: "CASH", collectedAt: f.now.toISOString(),
      paperReceiptReference: "PAPER-REVIEW-001" });
    const cashDetail = await review.detail(f.auths.DOCTOR_SECRETARY,
      { deviceId: cash.deviceId, actionId: cash.actionId });
    const cashInput = decisionInput(cash, { type: "MATCH_VERIFIED_CASH", paymentId: f.clinic.payment.id,
      expectedPaymentUpdatedAt: cashDetail.current.payment.updatedAt });
    await fails(() => resolveOfflineDomainReview(database, f.auths.DOCTOR_SECRETARY, cashInput, { clock }),
      "OFFLINE_REVIEW_CASH_NOT_VERIFIED");
    const lineItem = await database.paymentLineItem.findFirstOrThrow({ where: { paymentId: f.clinic.payment.id } });
    await database.paymentLineItem.update({ where: { id: lineItem.id }, data: { amount: "740.25" } });
    await database.paymentRecord.update({ where: { id: f.clinic.payment.id }, data: {
      externalReference: "PAPER-REVIEW-001" } });
    await fails(() => resolveOfflineDomainReview(database, f.auths.DOCTOR_SECRETARY, cashInput, { clock }),
      "OFFLINE_REVIEW_PAYMENT_CHANGED");
    const current = await review.detail(f.auths.DOCTOR_SECRETARY,
      { deviceId: cash.deviceId, actionId: cash.actionId });
    const exact = { ...cashInput, decision: { ...cashInput.decision,
      expectedPaymentUpdatedAt: current.current.payment.updatedAt } };
    await fails(() => resolveOfflineDomainReview(database, f.auths.DOCTOR_SECRETARY, exact, { clock }),
      "OFFLINE_REVIEW_CASH_NOT_VERIFIED");
    await database.paymentLineItem.update({ where: { id: lineItem.id }, data: { amount: "750.25" } });
    const before = await database.paymentRecord.findUniqueOrThrow({ where: { id: f.clinic.payment.id } });
    await sql.query(`CREATE FUNCTION "_offline_test_control"."reject_review_audit"() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'Synthetic review audit failure'; END $$`);
    await sql.query(`CREATE TRIGGER "offline_review_audit_reject" BEFORE INSERT ON "AuditLog"
      FOR EACH ROW EXECUTE FUNCTION "_offline_test_control"."reject_review_audit"()`);
    try {
      await assert.rejects(() => resolveOfflineDomainReview(database, f.auths.DOCTOR_SECRETARY, exact, { clock }));
      assert.equal((await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: cash.id } })).state,
        "NEEDS_REVIEW");
    } finally {
      await sql.query(`DROP TRIGGER "offline_review_audit_reject" ON "AuditLog"`);
      await sql.query(`DROP FUNCTION "_offline_test_control"."reject_review_audit"()`);
    }
    const resolved = await resolveOfflineDomainReview(database, f.auths.DOCTOR_SECRETARY, exact, { clock });
    assert.equal(resolved.canonicalPaymentId, f.clinic.payment.id);
    assert.deepEqual(await resolveOfflineDomainReview(database, f.auths.DOCTOR_SECRETARY, exact, { clock }), resolved);
    assert.deepEqual(await database.paymentRecord.findUniqueOrThrow({ where: { id: f.clinic.payment.id } }), before);
    assert.equal(await database.auditTrail.count({ where: { entityId: cash.id,
      action: "OFFLINE_DOMAIN_REVIEW_DECISION" } }), 1);
    const linkedCash = await stagedReview(database, f, installed, prepared, "cash.capture", {
      doctorId: f.clinic.doctor.id, existingPaymentId: null, billActionId: bill.actionId,
      billRevision: null, snapshot, amountCollectedCentavos: 70000, method: "CASH",
      collectedAt: f.now.toISOString(), paperReceiptReference: "PAPER-REVIEW-002" });
    await database.paymentRecord.update({ where: { id: f.clinic.payment.id }, data: {
      doctorServicePriceRuleId: rate.id, externalReference: "PAPER-REVIEW-002" } });
    const linkedDetail = await review.detail(f.auths.DOCTOR_SECRETARY,
      { deviceId: linkedCash.deviceId, actionId: linkedCash.actionId });
    await fails(() => resolveOfflineDomainReview(database, f.auths.DOCTOR_SECRETARY,
      decisionInput(linkedCash, { type: "MATCH_VERIFIED_CASH", paymentId: f.clinic.payment.id,
        expectedPaymentUpdatedAt: linkedDetail.current.payment.updatedAt }), { clock }),
    "OFFLINE_REVIEW_CASH_DUPLICATE");
    assert.equal((await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: linkedCash.id } })).state,
      "NEEDS_REVIEW");
  }, options);
});
