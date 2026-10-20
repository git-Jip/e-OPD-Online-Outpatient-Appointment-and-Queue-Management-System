import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { withOfflineTestDatabase } from "./support/offline-test-database.js";
import { preparationFixture, proof } from "./support/offline-preparation-fixtures.js";
import { projectOfflineDataset } from "../../src/services/offlineSnapshotService.js";
import { createOfflineCaptureService } from "../../src/services/offlineCaptureService.js";
import { createOfflineDiagnosisService, evaluateOfflineDiagnosisDraft } from "../../src/services/offlineDiagnosisService.js";
import { evaluateOfflineClinicalHistory } from "../../src/services/offlineHistoryFinalizationService.js";
import { evaluateOfflineBillDraft, evaluateOfflineCashCapture } from "../../src/services/offlineCashApplicationService.js";
import { hashOfflinePayload } from "../../src/security/offlineReceiptPolicy.js";

const options = { applyCapture: true, applyPreparation: true, applyApplication: true, applyDiagnosisNotes: true };

async function fixture(database, { preparedBill = false, failCashEffect = false } = {}) {
  const f = await preparationFixture(database, { projectDataset: projectOfflineDataset });
  await database.queueSession.update({ where: { id: f.clinic.queue.id }, data: { currentlyServingNumber: null } });
  const rate = await database.doctorServicePriceRule.create({ data: { doctorId: f.clinic.doctor.id,
    code: "OPD_SCHEDULE_CONSULTATION", category: "APPOINTMENT", name: "Prepared consultation", amount: "750.25",
    createdById: f.auths.DOCTOR.userId, updatedById: f.auths.DOCTOR.userId } });
  if (preparedBill) {
    await database.appointment.update({ where: { id: f.clinic.appointment.id }, data: {
      status: "COMPLETED", diagnosis: "Completed before disconnection", completedAt: f.now } });
    await database.queue.update({ where: { id: f.clinic.entry.id }, data: { status: "COMPLETED", completedAt: f.now } });
    await database.paymentRecord.update({ where: { id: f.clinic.payment.id }, data: {
      amountPaid: "0.00", status: "UNPAID", isPosted: true, paidAt: null, verifiedAt: null,
      verifiedById: null, recordedById: f.auths.DOCTOR_SECRETARY.userId,
      lineItems: { create: [{ label: "Prepared consultation", amount: "750.25", sortOrder: 0 }] },
    } });
  }
  const secondUser = await database.user.create({ data: { email: `${randomUUID()}@offline.test.invalid`,
    roleId: f.clinic.users.PATIENT.roleId, termsAcceptedAt: f.now, termsVersion: "offline-test",
    patient: { create: { firstName: "Second", lastName: "Patient", contactNumber: "09170000001",
      addressLine: "Synthetic test address", dateOfBirth: new Date("1992-01-01T00:00:00Z") } } },
  include: { patient: true } });
  const devices = {};
  for (const role of ["DOCTOR_SECRETARY", "DOCTOR"]) {
    const enrolled = await f.enroll(f.auths[role]);
    const prepared = await f.prepare(enrolled, role === "DOCTOR_SECRETARY" ? { patientIds: [secondUser.patient.id] } : {});
    devices[role] = { ...enrolled, prepared, activated: await f.activate(enrolled, prepared) };
  }
  let now = f.now;
  let failAfterCash = failCashEffect;
  const adapters = { "queue.history": evaluateOfflineClinicalHistory,
    "diagnosis.draft": evaluateOfflineDiagnosisDraft, "bill.draft": evaluateOfflineBillDraft,
    "cash.capture": async (...args) => {
      const decision = await evaluateOfflineCashCapture(...args);
      if (!failAfterCash || decision.state !== "APPLIED") return decision;
      return { ...decision, effect: async (...effectArgs) => {
        await decision.effect(...effectArgs);
        throw new Error("Synthetic failure after canonical cash writes");
      } };
    } };
  const captures = createOfflineCaptureService({ database, keys: f.keys, clock: () => now, adapters });
  const notes = createOfflineDiagnosisService({ database, clock: () => now, adapters });
  const send = async (role, kind, payload, actionId = randomUUID()) => {
    const installed = devices[role];
    const action = { deviceId: installed.device.deviceId, grantId: installed.prepared.result.grantId,
      actionId, kind, formatVersion: 1, capturedAt: f.now.toISOString(), payload };
    return captures.receive(f.auths[role], { ...action, grant: installed.activated.grant,
      signature: proof(installed.pair, { purpose: "eopd:offline:action", action }) });
  };
  const snapshot = { rateRuleId: rate.id, rateUpdatedAt: rate.updatedAt.toISOString(), rateAmountCentavos: 75025,
    lineItems: [{ label: "Procedure", amountCentavos: 20000 }], subtotalCentavos: 95025,
    discountCentavos: 5025, amountDueCentavos: 90000 };
  const bill = (historyActionId) => ({ doctorId: f.clinic.doctor.id, historyActionId,
    appointmentId: null, snapshot });
  const cash = (billActionId, reference = "PAPER-NEW-001") => ({ doctorId: f.clinic.doctor.id,
    billActionId, existingPaymentId: null, billRevision: null, snapshot,
    amountCollectedCentavos: 95000, method: "CASH", collectedAt: f.now.toISOString(),
    paperReceiptReference: reference });
  const sendFinishedHistory = async (patientId, finalActionId) => {
    const localConsultationId = randomUUID();
    let previous = null;
    let final;
    const events = ["REGISTERED", "CALLED", "SERVING", "FINISHED"];
    for (let index = 0; index < events.length; index += 1) {
      const payload = { localConsultationId, revision: index + 1, baseRevision: index,
        baseHistoryHash: previous ? hashOfflinePayload(previous) : null,
        claimId: devices.DOCTOR_SECRETARY.activated.claimId,
        doctorId: f.clinic.doctor.id, clinicDate: "2026-10-19", patientId,
        appointmentId: null, queueEntryId: null, baseAppointmentUpdatedAt: null,
        baseQueueUpdatedAt: null, provisionalLabel: "Temporary 1",
        events: events.slice(0, index + 1).map((type, sequence) => ({
          sequence: sequence + 1, type, occurredAt: f.now.toISOString(),
        })) };
      final = await send("DOCTOR_SECRETARY", "queue.history", payload,
        index === events.length - 1 ? finalActionId : randomUUID());
      previous = payload;
    }
    return final;
  };
  return { ...f, second: secondUser.patient, rate, devices, captures, notes, send, snapshot, bill, cash,
    sendFinishedHistory, later: (days = 0) => { now = new Date(f.now.getTime() + (days * 86_400_000) + 60_000); },
    failAfterCash: (value) => { failAfterCash = value; } };
}

test("out-of-order cash, bill and finished history converge after doctor note without provider I/O", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const historyActionId = randomUUID();
    const billActionId = randomUUID();
    const cashActionId = randomUUID();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = () => { throw new Error("Offline replay attempted provider I/O"); };
    try {
      const cash = await f.send("DOCTOR_SECRETARY", "cash.capture", f.cash(billActionId), cashActionId);
      assert.equal(cash.state, "WAITING_DEPENDENCY");
      const bill = await f.send("DOCTOR_SECRETARY", "bill.draft", f.bill(historyActionId), billActionId);
      assert.equal(bill.state, "WAITING_DEPENDENCY");
      const history = await f.sendFinishedHistory(f.second.id, historyActionId);
      assert.equal(history.state, "WAITING_DEPENDENCY");
      assert.equal(await database.paymentRecord.count({ where: { appointment: { patientId: f.second.id } } }), 0);
      f.later();
      const noteResult = await f.notes.create(f.auths.DOCTOR, history.receiptId, { submissionId: randomUUID(),
        diagnosis: "Doctor's exact post-sync diagnosis", consultedAt: f.now.toISOString() });
      const finalHistory = await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: history.receiptId } });
      const [billReceipt, cashReceipt] = await Promise.all([
        database.offlineActionReceipt.findUniqueOrThrow({ where: { id: bill.receiptId } }),
        database.offlineActionReceipt.findUniqueOrThrow({ where: { id: cash.receiptId } }),
      ]);
      assert.equal(billReceipt.state, "APPLIED", JSON.stringify({ noteResult, history: finalHistory.state,
        historyReason: finalHistory.reasonCode, bill: billReceipt.reasonCode, cash: cashReceipt.reasonCode }));
      assert.equal(cashReceipt.state, "APPLIED");
      assert.equal(cashReceipt.canonicalPaymentId, billReceipt.canonicalPaymentId);
      const payment = await database.paymentRecord.findUniqueOrThrow({ where: { id: cashReceipt.canonicalPaymentId },
        include: { lineItems: { orderBy: { sortOrder: "asc" } } } });
      assert.equal(payment.status, "VERIFIED");
      assert.equal(payment.amountDue.toFixed(2), "900.00");
      assert.equal(payment.amountPaid.toFixed(2), "950.00");
      assert.equal(payment.paidAt.toISOString(), f.now.toISOString());
      assert.equal(payment.verifiedAt.toISOString(), cashReceipt.appliedAt.toISOString());
      assert.notEqual(payment.paidAt.toISOString(), payment.verifiedAt.toISOString());
      assert.equal(payment.externalReference, null);
      assert.deepEqual(payment.lineItems.map((item) => item.amount.toFixed(2)), ["750.25", "200.00"]);
      assert.equal((await f.send("DOCTOR_SECRETARY", "cash.capture", f.cash(billActionId), cashActionId)).state, "APPLIED");
      assert.equal(await database.paymentRecord.count({ where: { appointmentId: payment.appointmentId } }), 1);
      assert.equal((await f.send("DOCTOR_SECRETARY", "cash.capture", f.cash(billActionId, "PAPER-NEW-002"))).state,
        "NEEDS_REVIEW");
      assert.equal((await database.paymentRecord.findUniqueOrThrow({ where: { id: payment.id } })).amountPaid.toFixed(2), "950.00");
    } finally { globalThis.fetch = originalFetch; }
  }, options);
});

test("prepared completed bill applies exact cash after delayed delivery, and a changed bill requires review", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database, { preparedBill: true });
    const prepared = f.devices.DOCTOR_SECRETARY.prepared.result.dataset.sections.visits
      .find((visit) => visit.id === f.clinic.appointment.id).bill;
    assert.equal(prepared.cashEligible, true);
    f.later(8);
    await database.userMfaSession.updateMany({ where: { userId: f.auths.DOCTOR_SECRETARY.userId },
      data: { expiresAt: new Date(f.now.getTime() + 10 * 86_400_000) } });
    const payload = { doctorId: f.clinic.doctor.id, billActionId: null,
      existingPaymentId: prepared.id, billRevision: prepared.billRevision,
      snapshot: prepared.captureSnapshot, amountCollectedCentavos: 70000, method: "CASH",
      collectedAt: f.now.toISOString(), paperReceiptReference: "PAPER-PREPARED-001" };
    const applied = await f.send("DOCTOR_SECRETARY", "cash.capture", payload);
    assert.equal(applied.state, "APPLIED");
    const payment = await database.paymentRecord.findUniqueOrThrow({ where: { id: prepared.id } });
    assert.equal(payment.paidAt.toISOString(), f.now.toISOString());
    assert.ok(payment.verifiedAt > payment.paidAt);
    assert.equal(payment.externalReference, null);
    assert.equal((await database.offlineCashCapture.findUniqueOrThrow({ where: { receiptId: applied.receiptId } })).paperReceiptReference,
      payload.paperReceiptReference);
    const reusedPaper = await f.send("DOCTOR_SECRETARY", "cash.capture", {
      ...payload, paperReceiptReference: " paper-prepared-001 " });
    assert.equal(reusedPaper.state, "NEEDS_REVIEW");
    assert.equal(reusedPaper.reasonCode, "OFFLINE_CASH_PAPER_REFERENCE_REUSED");
    const duplicate = await f.send("DOCTOR_SECRETARY", "cash.capture", { ...payload, paperReceiptReference: "PAPER-PREPARED-002" });
    assert.equal(duplicate.state, "NEEDS_REVIEW");
    assert.equal((await database.paymentRecord.findUniqueOrThrow({ where: { id: prepared.id } })).amountPaid.toFixed(2), "700.00");
  }, options);
});

test("a changed prepared bill or gateway uncertainty keeps cash evidence and cannot mark it paid", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database, { preparedBill: true });
    const prepared = f.devices.DOCTOR_SECRETARY.prepared.result.dataset.sections.visits
      .find((visit) => visit.id === f.clinic.appointment.id).bill;
    await database.paymentRecord.update({ where: { id: prepared.id }, data: {
      gatewayOperationToken: randomUUID(), billRevision: { increment: 1 } } });
    const payload = { doctorId: f.clinic.doctor.id, billActionId: null,
      existingPaymentId: prepared.id, billRevision: prepared.billRevision,
      snapshot: prepared.captureSnapshot, amountCollectedCentavos: 70000, method: "CASH",
      collectedAt: f.now.toISOString(), paperReceiptReference: "PAPER-CONFLICT-001" };
    const result = await f.send("DOCTOR_SECRETARY", "cash.capture", payload);
    assert.equal(result.state, "NEEDS_REVIEW");
    assert.equal(await database.offlineCashCapture.count({ where: { receiptId: result.receiptId } }), 1);
    const payment = await database.paymentRecord.findUniqueOrThrow({ where: { id: prepared.id } });
    assert.equal(payment.status, "UNPAID");
    assert.equal(payment.amountPaid.toFixed(2), "0.00");
    assert.equal(payment.billRevision, prepared.billRevision + 1);
  }, options);
});

test("concurrent distinct cash captures for one prepared bill settle only once", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database, { preparedBill: true });
    const prepared = f.devices.DOCTOR_SECRETARY.prepared.result.dataset.sections.visits
      .find((visit) => visit.id === f.clinic.appointment.id).bill;
    const payload = { doctorId: f.clinic.doctor.id, billActionId: null,
      existingPaymentId: prepared.id, billRevision: prepared.billRevision,
      snapshot: prepared.captureSnapshot, amountCollectedCentavos: 75025, method: "CASH",
      collectedAt: f.now.toISOString(), paperReceiptReference: "PAPER-RACE-001" };
    const outcomes = await Promise.all([
      f.send("DOCTOR_SECRETARY", "cash.capture", payload),
      f.send("DOCTOR_SECRETARY", "cash.capture", { ...payload, paperReceiptReference: "PAPER-RACE-002" }),
    ]);
    assert.deepEqual(outcomes.map((result) => result.state).sort(), ["APPLIED", "NEEDS_REVIEW"]);
    assert.equal(await database.offlineCashCapture.count({ where: { receiptId: { in: outcomes.map((result) => result.receiptId) } } }), 2);
    assert.equal(await database.auditTrail.count({ where: { action: "OFFLINE_CASH_APPLIED", entityId: prepared.id } }), 1);
    const payment = await database.paymentRecord.findUniqueOrThrow({ where: { id: prepared.id } });
    assert.equal(payment.status, "VERIFIED");
    assert.equal(payment.amountPaid.toFixed(2), "750.25");
  }, options);
});

test("a changed doctor rate reviews a staged new bill and its dependent cash", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const historyActionId = randomUUID();
    const billActionId = randomUUID();
    const bill = await f.send("DOCTOR_SECRETARY", "bill.draft", f.bill(historyActionId), billActionId);
    const cash = await f.send("DOCTOR_SECRETARY", "cash.capture", f.cash(billActionId, "PAPER-RATE-001"));
    await database.doctorServicePriceRule.update({ where: { id: f.rate.id }, data: { amount: "760.25" } });
    const history = await f.sendFinishedHistory(f.second.id, historyActionId);
    f.later();
    await f.notes.create(f.auths.DOCTOR, history.receiptId, { submissionId: randomUUID(),
      diagnosis: "Doctor's exact post-sync diagnosis", consultedAt: f.now.toISOString() });
    assert.equal((await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: bill.receiptId } })).state, "NEEDS_REVIEW");
    assert.equal((await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: cash.receiptId } })).state, "NEEDS_REVIEW");
    assert.equal(await database.paymentRecord.count({ where: { appointment: { patientId: f.second.id } } }), 0);
  }, options);
});

test("a bill arriving after clinical completion replaces only its attributable automatic base", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database);
    const historyActionId = randomUUID();
    const history = await f.sendFinishedHistory(f.second.id, historyActionId);
    f.later();
    await f.notes.create(f.auths.DOCTOR, history.receiptId, { submissionId: randomUUID(),
      diagnosis: "Doctor's exact post-sync diagnosis", consultedAt: f.now.toISOString() });
    const appliedHistory = await database.offlineActionReceipt.findUniqueOrThrow({ where: { id: history.receiptId } });
    assert.equal(appliedHistory.state, "APPLIED");
    const automatic = await database.paymentRecord.findUniqueOrThrow({ where: {
      appointmentId: appliedHistory.canonicalAppointmentId }, include: { lineItems: true } });
    assert.equal(automatic.isPosted, false);
    assert.equal(automatic.billRevision, 0);
    const billActionId = randomUUID();
    const bill = await f.send("DOCTOR_SECRETARY", "bill.draft", f.bill(historyActionId), billActionId);
    assert.equal(bill.state, "APPLIED");
    assert.equal(bill.canonical.paymentId, automatic.id);
    const cash = await f.send("DOCTOR_SECRETARY", "cash.capture", f.cash(billActionId, "PAPER-AUTO-001"));
    assert.equal(cash.state, "APPLIED");
    assert.equal(cash.canonical.paymentId, automatic.id);
    const payment = await database.paymentRecord.findUniqueOrThrow({ where: { id: automatic.id } });
    assert.equal(payment.status, "VERIFIED");
    assert.equal(payment.amountDue.toFixed(2), "900.00");
  }, options);
});

test("cash write, audit and applied acknowledgement roll back together after an injected failure", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await fixture(database, { preparedBill: true, failCashEffect: true });
    const prepared = f.devices.DOCTOR_SECRETARY.prepared.result.dataset.sections.visits
      .find((visit) => visit.id === f.clinic.appointment.id).bill;
    const payload = { doctorId: f.clinic.doctor.id, billActionId: null,
      existingPaymentId: prepared.id, billRevision: prepared.billRevision,
      snapshot: prepared.captureSnapshot, amountCollectedCentavos: 70000, method: "CASH",
      collectedAt: f.now.toISOString(), paperReceiptReference: "PAPER-FAULT-001" };
    const actionId = randomUUID();
    await assert.rejects(() => f.send("DOCTOR_SECRETARY", "cash.capture", payload, actionId));
    assert.equal((await database.paymentRecord.findUniqueOrThrow({ where: { id: prepared.id } })).status, "UNPAID");
    const receipt = await database.offlineActionReceipt.findUniqueOrThrow({ where: {
      deviceId_actionId: { deviceId: f.devices.DOCTOR_SECRETARY.device.deviceId, actionId },
    } });
    assert.equal(receipt.state, "RECEIVED");
    assert.equal(await database.offlineCashCapture.count({ where: { receiptId: receipt.id } }), 1);
    f.failAfterCash(false);
    assert.equal((await f.send("DOCTOR_SECRETARY", "cash.capture", payload, actionId)).state, "APPLIED");
    assert.equal((await database.paymentRecord.findUniqueOrThrow({ where: { id: prepared.id } })).status, "VERIFIED");
  }, options);
});
