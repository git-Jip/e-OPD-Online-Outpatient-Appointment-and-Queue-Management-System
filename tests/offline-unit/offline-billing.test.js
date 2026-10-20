import test from "node:test";
import assert from "node:assert/strict";
import { buildNewBillSnapshot, parsePesos, pendingCashTotals, preparedRateForTurn,
  selectOfflineBillingVisits } from "../../client/src/offline/secretary/offlineBilling.js";

const doctorId = "11111111-1111-4111-8111-111111111111";
const patientId = "22222222-2222-4222-8222-222222222222";
const appointmentId = "33333333-3333-4333-8333-333333333333";
const ruleId = "44444444-4444-4444-8444-444444444444";
const historyActionId = "55555555-5555-4555-8555-555555555555";
const issuedAt = "2026-10-20T00:00:00.000Z";
const session = { doctorId, claimId: "66666666-6666-4666-8666-666666666666",
  identity: { deviceId: "77777777-7777-4777-8777-777777777777", ownerUserId: "88888888-8888-4888-8888-888888888888" },
  queueSessionId: "99999999-9999-4999-8999-999999999999", clinicDate: "2026-10-20",
  scope: { patientIds: [patientId], appointmentIds: [appointmentId] } };
const state = { doctorId, claimId: session.claimId, deviceId: session.identity.deviceId,
  ownerUserId: session.identity.ownerUserId, queueSessionId: session.queueSessionId, clinicDate: session.clinicDate,
  turns: [{ localConsultationId: appointmentId, patientId, appointmentId, queueEntryId: appointmentId,
    provisionalLabel: null, status: "FINISHED", lastActionId: historyActionId,
    events: [{ type: "FINISHED", occurredAt: issuedAt }] }] };
const rate = { id: ruleId, doctorId, code: "OPD_SCHEDULE_CONSULTATION", category: "APPOINTMENT",
  currency: "PHP", amount: "700.00", updatedAt: issuedAt };
const snapshot = { sections: { visits: [{ id: appointmentId, patientId, doctorId, bookingPath: "SCHEDULE", bill: null }], rates: [rate] } };

test("peso parser uses exact centavos and bounds the shared onsite range", () => {
  assert.equal(parsePesos("0.01", { positive: true }), 1);
  assert.equal(parsePesos("1000000.00"), 100_000_000);
  for (const value of ["1.001", "1e3", "-1", "1000000.01", "", "01.00"]) assert.throws(() => parsePesos(value));
  assert.throws(() => parsePesos("0", { positive: true }));
});

test("new bill preserves doctor rate identity, exact lines, discount and positive due", () => {
  assert.equal(preparedRateForTurn(snapshot, session, state.turns[0]), rate);
  assert.deepEqual(buildNewBillSnapshot(rate, { lineItems: [{ label: "Procedure", amount: "200.50" }], discount: "40.25" }), {
    rateRuleId: ruleId, rateUpdatedAt: issuedAt, rateAmountCentavos: 70000,
    lineItems: [{ label: "Procedure", amountCentavos: 20050 }], subtotalCentavos: 90050,
    discountCentavos: 4025, amountDueCentavos: 86025,
  });
  assert.throws(() => buildNewBillSnapshot(rate, { discount: "700" }), /positive/);
  assert.throws(() => buildNewBillSnapshot(rate, { lineItems: [{ label: "x", amount: "1" }] }), /label/);
  assert.throws(() => buildNewBillSnapshot(rate, { lineItems: Array(21).fill({ label: "Extra", amount: "1" }) }), /invalid/);
});

test("missing or other-doctor rate is refused; locally finished visit is selectable", () => {
  assert.throws(() => preparedRateForTurn({ sections: { ...snapshot.sections, rates: [{ ...rate, doctorId: patientId }] } }, session, state.turns[0]));
  assert.throws(() => preparedRateForTurn({ sections: { ...snapshot.sections, rates: [rate, rate] } }, session, state.turns[0]));
  const visits = selectOfflineBillingVisits(state, snapshot, session, []);
  assert.equal(visits.length, 1);
  assert.equal(visits[0].historyActionId, historyActionId);
});

test("eligible prepared completed bill retains its canonical ID, revision and amounts", () => {
  const preparedBill = { id: ruleId, appointmentId, billRevision: 3, cashEligible: true,
    captureSnapshot: { rateRuleId: null, rateUpdatedAt: null, rateAmountCentavos: 70000,
      lineItems: [], subtotalCentavos: 70000, discountCentavos: 5000, amountDueCentavos: 65000 } };
  const preparedState = { ...state, turns: [] };
  const preparedSnapshot = { sections: { ...snapshot.sections,
    visits: [{ ...snapshot.sections.visits[0], bill: preparedBill }] } };
  const [visit] = selectOfflineBillingVisits(preparedState, preparedSnapshot, session, []);
  assert.equal(visit.preparedBill, preparedBill);
  assert.equal(visit.historyActionId, null);
  assert.equal(visit.preparedBill.captureSnapshot.amountDueCentavos, 65000);
});

test("pending cash total includes durable waiting/review receipts but excludes terminal receipts", () => {
  const rows = [null, "RECEIVED", "WAITING_DEPENDENCY", "NEEDS_REVIEW", "APPLIED", "RESOLVED"].map((state) => ({
    action: { kind: "cash.capture", payload: { amountCollectedCentavos: 70000 } },
    acknowledgement: state ? { state } : null,
  }));
  assert.deepEqual(pendingCashTotals(rows), { count: 4, amountCentavos: 280000 });
});
