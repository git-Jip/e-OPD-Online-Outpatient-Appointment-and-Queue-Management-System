import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { checkedOfflineBill, checkedOfflineCash, exactPaymentCentavos, paymentAmount } from "../../src/common/validators/offlineCashSchemas.js";

const doctorId = randomUUID();
const actionId = randomUUID();
const rateId = randomUUID();
const snapshot = { rateRuleId: rateId, rateUpdatedAt: "2026-10-19T00:00:00.000Z",
  rateAmountCentavos: 70000, lineItems: [{ label: "Procedure", amountCentavos: 20050 }],
  subtotalCentavos: 90050, discountCentavos: 4025, amountDueCentavos: 86025 };
const bill = { doctorId, historyActionId: actionId, appointmentId: null, snapshot };
const cash = { doctorId, billActionId: actionId, existingPaymentId: null, billRevision: null, snapshot,
  amountCollectedCentavos: 90000, method: "CASH", collectedAt: "2026-10-19T01:00:00.000Z",
  paperReceiptReference: " Paper-101 " };

test("bill and cash evidence retain exact immutable amounts and paper references", () => {
  assert.equal(checkedOfflineBill(bill).snapshotHash, checkedOfflineCash(cash).snapshotHash);
  assert.equal(checkedOfflineCash(cash).paperReceiptReference, " Paper-101 ");
  assert.equal(paymentAmount(90000), "900.00");
  assert.equal(exactPaymentCentavos({ toFixed: () => "900.00" }), 90000);
});

test("partial, noncash, missing paper reference, zero due and inconsistent totals are refused", () => {
  for (const change of [{ amountCollectedCentavos: 86024 }, { method: "ONLINE" },
    { paperReceiptReference: "  " }, { snapshot: { ...snapshot, amountDueCentavos: 0 } },
    { snapshot: { ...snapshot, subtotalCentavos: 90051 } }]) {
    assert.throws(() => checkedOfflineCash({ ...cash, ...change }));
  }
  assert.throws(() => checkedOfflineBill({ ...bill, snapshot: { ...snapshot, rateUpdatedAt: null } }));
});

test("canonical decimal conversion is exact and rejects out-of-range money", () => {
  assert.equal(paymentAmount(1), "0.01");
  assert.equal(paymentAmount(100_000_000), "1000000.00");
  assert.throws(() => paymentAmount(100_000_001));
  assert.throws(() => paymentAmount(0.5));
  assert.throws(() => exactPaymentCentavos({ toFixed: () => "1000000.01" }));
});
