import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { withOfflineTestDatabase } from "./support/offline-test-database.js";
import { preparationFixture, proof } from "./support/offline-preparation-fixtures.js";
import { projectOfflineDataset } from "../../src/services/offlineSnapshotService.js";
import { createOfflineCaptureService } from "../../src/services/offlineCaptureService.js";
import { evaluateOfflineClinicalHistory } from "../../src/services/offlineHistoryFinalizationService.js";
import { evaluateOfflineDiagnosisDraft } from "../../src/services/offlineDiagnosisService.js";
import { evaluateOfflineBillDraft, evaluateOfflineCashCapture } from "../../src/services/offlineCashApplicationService.js";
import { createOfflineQueueResumeService } from "../../src/services/offlineQueueResumeService.js";
import { createOfflineReviewService } from "../../src/services/offlineReviewService.js";
import { transitionOfflineActionReceipt } from "../../src/services/offlineActionReceiptService.js";
import { offlineDigest } from "../../src/security/offlineGrantCrypto.js";

const options = { applyCapture: true, applyPreparation: true, applyApplication: true, applyDiagnosisNotes: true };

async function fixture(database, { newPatient = false, existingWaiting = false, pendingCash = false } = {}) {
  const f = await preparationFixture(database, { projectDataset: projectOfflineDataset });
  const otherClerkUserId = `user_${f.clinic.secretary2.id}`;
  await database.user.update({ where: { id: f.clinic.secretary2.id }, data: { firebaseUid: `clerk:${otherClerkUserId}` } });
  await database.userMfaFactor.create({ data: { userId: f.clinic.secretary2.id, confirmedAt: f.now,
    secretEnvelope: "test-only-encrypted-secret" } });
  await database.userMfaSession.create({ data: { userId: f.clinic.secretary2.id,
    clerkSessionId: "sess_offline_preparation_tests", factorVersion: 1, verifiedAt: f.now,
    stepUpAt: f.now, expiresAt: new Date(f.now.getTime() + 43_200_000) } });
  const otherSecretaryAuth = { userId: f.clinic.secretary2.id, role: "DOCTOR_SECRETARY",
    clerkUserId: otherClerkUserId, clerkSessionId: "sess_offline_preparation_tests" };
  if (pendingCash) await database.paymentRecord.delete({ where: { id: f.clinic.payment.id } });
  if (existingWaiting) {
    f.clinic.entry = await database.queue.update({ where: { id: f.clinic.entry.id }, data: { status: "WAITING" } });
    f.clinic.appointment = await database.appointment.update({ where: { id: f.clinic.appointment.id }, data: { status: "IN_QUEUE" } });
    await database.queueSession.update({ where: { id: f.clinic.queue.id }, data: { currentlyServingNumber: null } });
  }
  const rate = await database.doctorServicePriceRule.create({ data: { doctorId: f.clinic.doctor.id,
    code: "OPD_SCHEDULE_CONSULTATION", category: "APPOINTMENT", name: "Synthetic consultation", amount: "750.25",
    createdById: f.auths.DOCTOR.userId, updatedById: f.auths.DOCTOR.userId } });
  const existingRate = pendingCash ? await database.doctorServicePriceRule.create({ data: {
    doctorId: f.clinic.doctor.id, code: "OPD_CONSULTATION", category: "APPOINTMENT",
    name: "Synthetic existing consultation", amount: "750.25",
    createdById: f.auths.DOCTOR.userId, updatedById: f.auths.DOCTOR.userId,
  } }) : null;
  let patientId = f.clinic.patient.id;
  if (newPatient) {
    const user = await database.user.create({ data: { email: `${randomUUID()}@offline.test.invalid`,
      roleId: f.clinic.users.PATIENT.roleId, termsAcceptedAt: f.now, termsVersion: "offline-test",
      patient: { create: { firstName: "Another", lastName: "Patient", contactNumber: "09179999111",
        addressLine: "Synthetic test address", dateOfBirth: new Date("1992-01-01T00:00:00Z") } } },
    include: { patient: true } });
    patientId = user.patient.id;
  }
  const devices = {};
  for (const role of ["DOCTOR_SECRETARY", "DOCTOR"]) {
    const installed = await f.enroll(f.auths[role]);
    const prepared = await f.prepare(installed, role === "DOCTOR_SECRETARY" ? { patientIds: [patientId] } : {});
    devices[role] = { ...installed, prepared, activated: await f.activate(installed, prepared) };
  }
  const later = new Date(f.now.getTime() + 60_000);
  const capture = createOfflineCaptureService({ database, keys: f.keys, clock: () => later,
    adapters: { "queue.history": evaluateOfflineClinicalHistory, "diagnosis.draft": evaluateOfflineDiagnosisDraft,
      "bill.draft": evaluateOfflineBillDraft, "cash.capture": evaluateOfflineCashCapture } });
  const send = (role, kind, payload) => {
    const installed = devices[role];
    const action = { deviceId: installed.device.deviceId, grantId: installed.prepared.result.grantId,
      actionId: randomUUID(), kind, formatVersion: 1, capturedAt: f.now.toISOString(), payload };
    return capture.receive(f.auths[role], { ...action, grant: installed.activated.grant,
      signature: proof(installed.pair, { purpose: "eopd:offline:action", action }) });
  };
  const history = (type, existing) => ({ localConsultationId: randomUUID(), revision: 1, baseRevision: 0,
    baseHistoryHash: null, claimId: devices.DOCTOR_SECRETARY.activated.claimId, doctorId: f.clinic.doctor.id,
    clinicDate: "2026-10-19", patientId, appointmentId: existing ? f.clinic.appointment.id : null,
    queueEntryId: existing ? f.clinic.entry.id : null,
    baseAppointmentUpdatedAt: existing ? f.clinic.appointment.updatedAt.toISOString() : null,
    baseQueueUpdatedAt: existing ? f.clinic.entry.updatedAt.toISOString() : null,
    provisionalLabel: existing ? null : "Temporary 1",
    events: [{ sequence: 1, type, occurredAt: f.now.toISOString() }] });
  return { ...f, patientId, rate: existingRate ?? rate, devices, later, send, history, otherSecretaryAuth,
    resume: createOfflineQueueResumeService({ database, clock: () => later }) };
}

test("secretary confirms a new active turn once and receives only a server queue number", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database, { newPatient: true });
    const saved = await f.send("DOCTOR_SECRETARY", "queue.history", f.history("REGISTERED", false));
    const key = { deviceId: f.devices.DOCTOR_SECRETARY.device.deviceId, actionId: saved.actionId };
    const proposal = await f.resume.proposal(f.auths.DOCTOR_SECRETARY, key);
    assert.equal(proposal.state, "PROPOSAL");
    assert.equal(proposal.officialQueueNumber, null);
    const input = { ...key, resumeId: randomUUID(), decision: "CONFIRM_ACTIVE_HANDOFF", expected: proposal.version };
    const first = await f.resume.confirm(f.auths.DOCTOR_SECRETARY, input);
    assert.equal(first.state, "RESOLVED");
    assert.equal(first.officialQueueNumber, 8);
    assert.equal((await database.queue.findUniqueOrThrow({ where: { id: first.queueEntryId } })).status, "WAITING");
    assert.equal((await database.appointment.findUniqueOrThrow({ where: { id: first.appointmentId } })).status, "IN_QUEUE");
    assert.equal((await database.queueSession.findUniqueOrThrow({ where: { id: f.clinic.queue.id } })).currentlyServingNumber, 7);
    assert.equal((await f.resume.confirm(f.auths.DOCTOR_SECRETARY, input)).replay, true);
    assert.equal(await database.appointment.count({ where: { patientId: f.patientId } }), 1);
    await assert.rejects(() => f.resume.confirm(f.auths.DOCTOR_SECRETARY,
      { ...input, resumeId: randomUUID() }), (error) => error.details?.code === "OFFLINE_LIVE_ALREADY_DECIDED");
    await assert.rejects(() => f.resume.confirm(f.auths.DOCTOR_SECRETARY,
      { ...input, expected: { ...input.expected, lastIssuedNumber: 99 } }),
    (error) => error.details?.code === "OFFLINE_LIVE_ALREADY_DECIDED");
    await assert.rejects(() => f.resume.proposal(f.auths.DOCTOR, key), (error) => error.statusCode === 403);
    await assert.rejects(() => f.resume.proposal(f.otherSecretaryAuth, key), (error) => error.statusCode === 404);
  }, options);
});

test("a live queue version change rejects stale confirmation without allocating another number", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database, { newPatient: true });
    const saved = await f.send("DOCTOR_SECRETARY", "queue.history", f.history("REGISTERED", false));
    const key = { deviceId: f.devices.DOCTOR_SECRETARY.device.deviceId, actionId: saved.actionId };
    const proposal = await f.resume.proposal(f.auths.DOCTOR_SECRETARY, key);
    await database.queueSession.update({ where: { id: f.clinic.queue.id }, data: { lastIssuedNumber: { increment: 1 } } });
    await assert.rejects(() => f.resume.confirm(f.auths.DOCTOR_SECRETARY, { ...key, resumeId: randomUUID(),
      decision: "CONFIRM_ACTIVE_HANDOFF", expected: proposal.version }),
    (error) => error.details?.code === "OFFLINE_LIVE_PROPOSAL_STALE");
    assert.equal(await database.appointment.count({ where: { patientId: f.patientId } }), 0);
  }, options);
});

test("an existing active turn keeps its canonical queue row and does not replay the local call", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database, { existingWaiting: true });
    const saved = await f.send("DOCTOR_SECRETARY", "queue.history", f.history("CALLED", true));
    const key = { deviceId: f.devices.DOCTOR_SECRETARY.device.deviceId, actionId: saved.actionId };
    const proposal = await f.resume.proposal(f.auths.DOCTOR_SECRETARY, key);
    assert.equal(proposal.type, "ACTIVE_HANDOFF");
    assert.equal(proposal.officialQueueNumber, 7);
    const completed = await f.resume.confirm(f.auths.DOCTOR_SECRETARY, { ...key, resumeId: randomUUID(),
      decision: "CONFIRM_ACTIVE_HANDOFF", expected: proposal.version });
    assert.equal(completed.queueEntryId, f.clinic.entry.id);
    assert.equal(completed.officialQueueNumber, 7);
    assert.equal((await database.queue.findUniqueOrThrow({ where: { id: f.clinic.entry.id } })).status, "WAITING");
    assert.equal((await database.queueSession.findUniqueOrThrow({ where: { id: f.clinic.queue.id } })).currentlyServingNumber, null);
  }, options);
});

test("exact finished same-pointer handoff completes one visit, wakes cash and refuses a changed pointer", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database, { pendingCash: true });
    const saved = await f.send("DOCTOR_SECRETARY", "queue.history", f.history("FINISHED", true));
    const snapshot = { rateRuleId: f.rate.id, rateUpdatedAt: f.rate.updatedAt.toISOString(), rateAmountCentavos: 75025,
      lineItems: [{ label: "Procedure", amountCentavos: 20000 }], subtotalCentavos: 95025,
      discountCentavos: 5025, amountDueCentavos: 90000 };
    const bill = await f.send("DOCTOR_SECRETARY", "bill.draft", { doctorId: f.clinic.doctor.id,
      historyActionId: saved.actionId, appointmentId: f.clinic.appointment.id, snapshot });
    const cash = await f.send("DOCTOR_SECRETARY", "cash.capture", { doctorId: f.clinic.doctor.id,
      billActionId: bill.actionId, existingPaymentId: null, billRevision: null, snapshot,
      amountCollectedCentavos: 95000, method: "CASH", collectedAt: f.now.toISOString(),
      paperReceiptReference: "PAPER-SAME-POINTER-001" });
    assert.equal(cash.state, "WAITING_DEPENDENCY", JSON.stringify({ bill, cash }));
    for (const [savedReceipt, code] of [[bill, "OFFLINE_BILL_HISTORY_REVIEW"], [cash, "OFFLINE_CASH_BILL_REVIEW"]]) {
      await transitionOfflineActionReceipt(database, { userId: f.auths.DOCTOR_SECRETARY.userId,
        deviceId: savedReceipt.deviceId, actionId: savedReceipt.actionId,
        actorUserId: f.auths.DOCTOR_SECRETARY.userId, state: "NEEDS_REVIEW", reasonCode: code, now: f.later });
    }
    const review = createOfflineReviewService({ database, clock: () => f.later });
    assert.deepEqual((await review.list(f.auths.DOCTOR_SECRETARY)).pendingCash,
      { count: 1, amountCentavos: 95000 });
    await f.send("DOCTOR", "diagnosis.draft", { doctorId: f.clinic.doctor.id,
      appointmentId: f.clinic.appointment.id, baseAppointmentUpdatedAt: f.clinic.appointment.updatedAt.toISOString(),
      baseDiagnosisHash: offlineDigest(f.clinic.appointment.diagnosis), diagnosis: "Reviewed final diagnosis" });
    const key = { deviceId: f.devices.DOCTOR_SECRETARY.device.deviceId, actionId: saved.actionId };
    const proposal = await f.resume.proposal(f.auths.DOCTOR_SECRETARY, key);
    assert.equal(proposal.type, "FINISHED_SAME_POINTER");
    assert.equal(proposal.proposedDiagnosis, "Reviewed final diagnosis");
    assert.equal(proposal.currentDiagnosis, "Synthetic retained diagnosis");
    const input = { ...key, resumeId: randomUUID(), decision: "CONFIRM_FINISHED_SAME_POINTER", expected: proposal.version };
    await database.queueSession.update({ where: { id: f.clinic.queue.id }, data: { currentlyServingNumber: 8 } });
    await assert.rejects(() => f.resume.confirm(f.auths.DOCTOR_SECRETARY, input),
      (error) => error.details?.code === "OFFLINE_LIVE_PROPOSAL_STALE");
    assert.equal((await database.queue.findUniqueOrThrow({ where: { id: f.clinic.entry.id } })).status, "SERVING");
    await database.queueSession.update({ where: { id: f.clinic.queue.id }, data: { currentlyServingNumber: 7 } });
    const fresh = await f.resume.proposal(f.auths.DOCTOR_SECRETARY, key);
    const completed = await f.resume.confirm(f.auths.DOCTOR_SECRETARY, { ...input, expected: fresh.version });
    assert.equal(completed.state, "APPLIED");
    assert.equal((await database.queue.findUniqueOrThrow({ where: { id: f.clinic.entry.id } })).status, "COMPLETED");
    assert.equal((await database.queueSession.findUniqueOrThrow({ where: { id: f.clinic.queue.id } })).currentlyServingNumber, null);
    assert.equal((await database.appointment.findUniqueOrThrow({ where: { id: f.clinic.appointment.id } })).diagnosis, "Reviewed final diagnosis");
    const paid = await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: cash.receiptId } });
    assert.equal(paid.state, "APPLIED", JSON.stringify({ completed, bill: await database.offlineActionReceipt.findUnique({ where: { id: bill.receiptId } }), cash: paid }));
    assert.equal((await database.paymentRecord.findUniqueOrThrow({ where: { id: paid.canonicalPaymentId } })).status, "VERIFIED");
    assert.deepEqual((await review.list(f.auths.DOCTOR_SECRETARY)).pendingCash,
      { count: 0, amountCentavos: 0 });
  }, options);
});
