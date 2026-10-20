import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { assertOfflineReceiptTransition, canonicalOfflinePayload, hashOfflinePayload } from "../../src/security/offlineReceiptPolicy.js";
import { validateOfflineCapturePayload } from "../../src/services/offlineActionStagingService.js";
import { sampleSnapshot } from "../integration/support/offline-capture-fixtures.js";

test("pending receipts can wait, require review or reach an explicit terminal outcome", () => {
  for (const from of ["RECEIVED", "WAITING_DEPENDENCY", "NEEDS_REVIEW"]) {
    for (const to of ["WAITING_DEPENDENCY", "NEEDS_REVIEW", "APPLIED", "RESOLVED"]) {
      assert.doesNotThrow(() => assertOfflineReceiptTransition(from, to));
    }
  }
  for (const from of ["WAITING_DEPENDENCY", "NEEDS_REVIEW"]) {
    assert.throws(() => assertOfflineReceiptTransition(from, "RECEIVED"), { statusCode: 409 });
  }
});

test("terminal outcomes cannot return to pending or become a different outcome", () => {
  for (const from of ["APPLIED", "RESOLVED"]) {
    assert.doesNotThrow(() => assertOfflineReceiptTransition(from, from));
    for (const to of ["RECEIVED", "WAITING_DEPENDENCY", "NEEDS_REVIEW", "APPLIED", "RESOLVED"].filter((state) => state !== from)) {
      assert.throws(() => assertOfflineReceiptTransition(from, to), { statusCode: 409 });
    }
  }
  for (const value of ["SYNCED", "", null, "__proto__"]) {
    assert.throws(() => assertOfflineReceiptTransition(value, "APPLIED"), { statusCode: 409 });
    assert.throws(() => assertOfflineReceiptTransition("RECEIVED", value), { statusCode: 409 });
  }
});

test("canonical payload hashing is stable across key order and preserves ordered evidence", () => {
  assert.equal(canonicalOfflinePayload({ b: 2, a: 1 }), '{"a":1,"b":2}');
  assert.equal(hashOfflinePayload({ b: 2, a: 1 }), "43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777");
  assert.equal(hashOfflinePayload({ a: { z: 1, y: 2 }, b: [1, 2] }), hashOfflinePayload({ b: [1, 2], a: { y: 2, z: 1 } }));
  assert.notEqual(hashOfflinePayload([1, 2]), hashOfflinePayload([2, 1]));
  assert.notEqual(hashOfflinePayload("Original text "), hashOfflinePayload("Original text"));
});

test("non-JSON values, cycles and getters are rejected without exposing payload text", () => {
  const cyclic = {}; cyclic.self = cyclic;
  let getterCalls = 0;
  const getter = Object.defineProperty({}, "diagnosis", { enumerable: true, get() { getterCalls += 1; return "sensitive"; } });
  const arrayGetter = Object.defineProperty([], "0", { get() { getterCalls += 1; return "sensitive"; } });
  const hidden = Object.defineProperty({}, "hidden", { value: "sensitive" });
  for (const value of [undefined, NaN, Infinity, 1n, new Date(), { text: undefined }, cyclic, getter, arrayGetter, hidden,
    Object.assign([], { hidden: 1 }), { [Symbol("evidence")]: 1 }, new Array(1), () => {}]) {
    assert.throws(() => canonicalOfflinePayload(value), { statusCode: 400, details: { code: "OFFLINE_INVALID_PAYLOAD" } });
  }
  assert.equal(getterCalls, 0);
});

test("payload bounds count encoded bytes, nesting and nodes", () => {
  assert.equal(Buffer.byteLength(canonicalOfflinePayload("x".repeat(65534))), 65536);
  assert.throws(() => canonicalOfflinePayload("é".repeat(32768)), { statusCode: 400 });
  let nested = 0;
  for (let index = 0; index < 18; index += 1) nested = { nested };
  assert.throws(() => canonicalOfflinePayload(nested), { statusCode: 400 });
  assert.throws(() => canonicalOfflinePayload(Array.from({ length: 5001 }, () => 1)), { statusCode: 400 });
});

test("cash capture accepts integer centavos and refuses partial, zero, non-cash and inconsistent bills", () => {
  const payload = { doctorId: randomUUID(), billActionId: randomUUID(), existingPaymentId: null, billRevision: null,
    snapshot: sampleSnapshot(), amountCollectedCentavos: 70000, method: "CASH",
    collectedAt: "2026-10-19T01:00:00.000Z", paperReceiptReference: "PAPER-001" };
  assert.deepEqual(validateOfflineCapturePayload("cash.capture", payload), payload);
  for (const patch of [{ amountCollectedCentavos: 69999 }, { amountCollectedCentavos: 0 },
    { amountCollectedCentavos: 70000.01 }, { method: "CARD" }, { paperReceiptReference: " " },
    { paymentProvider: "not-allowed" }, { snapshot: { ...payload.snapshot, amountDueCentavos: 0 } },
    { snapshot: { ...payload.snapshot, discountCentavos: 1 } },
    { snapshot: { ...payload.snapshot, lineItems: [{ label: "Extra", amountCentavos: 1 }] } }]) {
    assert.throws(() => validateOfflineCapturePayload("cash.capture", { ...payload, ...patch }), { name: "ZodError" });
  }
  assert.doesNotThrow(() => validateOfflineCapturePayload("cash.capture", { ...payload, amountCollectedCentavos: 80000 }));
});

test("prepared legacy bills may omit a doctor rate while new bill drafts require it", () => {
  const snapshot = { ...sampleSnapshot(), rateRuleId: null, rateUpdatedAt: null };
  assert.doesNotThrow(() => validateOfflineCapturePayload("cash.capture", {
    doctorId: randomUUID(), billActionId: null, existingPaymentId: randomUUID(), billRevision: 0,
    snapshot, amountCollectedCentavos: 70000, method: "CASH", collectedAt: "2026-10-19T01:00:00.000Z", paperReceiptReference: "PAPER",
  }));
  assert.throws(() => validateOfflineCapturePayload("bill.draft", {
    doctorId: randomUUID(), appointmentId: randomUUID(), historyActionId: null, snapshot,
  }), { name: "ZodError" });
});
