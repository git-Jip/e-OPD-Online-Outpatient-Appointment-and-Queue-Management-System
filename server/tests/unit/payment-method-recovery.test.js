import assert from "node:assert/strict";
import test from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "report-method-recovery-key-with-32-characters";
process.env.PAYMONGO_SECRET_KEY = `sk_test_${"fixture".repeat(4)}`;
const { prisma } = await import("../../src/config/prisma.js");
const { recoverPayMongoPaymentMethod } = await import("../../src/services/paymentService.js");

function replace(t, target, method, implementation) {
  const previous = target[method];
  target[method] = t.mock.fn(implementation);
  t.after(() => { target[method] = previous; });
  return target[method];
}

function setup(t, extra = {}) {
  const payment = { id: "fixture-payment", status: "VERIFIED", amountPaid: 200,
    paymongoPaymentId: "pay_fixture", paymongoPaymentMethodType: null, ...extra };
  replace(t, prisma.paymentRecord, "findUnique", async () => ({ ...payment }));
  replace(t, prisma, "$transaction", async operation => operation(prisma));
  const updates = replace(t, prisma.paymentRecord, "updateMany", async ({ data }) => {
    assert.deepEqual(Object.keys(data), ["paymongoPaymentMethodType"], "Recovery may only change the recorded method detail.");
    Object.assign(payment, data);
    return { count: 1 };
  });
  const audit = replace(t, prisma.auditTrail, "create", async () => ({}));
  return { payment, updates, audit };
}

test("historical method recovery defaults to dry-run and only saves exact, settled gateway evidence", async t => {
  const { payment, updates, audit } = setup(t);
  const request = replace(t, globalThis, "fetch", async (_url, options) => {
    assert.equal(options.method, "GET");
    return { ok: true, json: async () => ({ data: { id: "pay_fixture", attributes: {
      amount: 20_000, currency: "PHP", status: "paid", source: { type: "gcash" },
    } } }) };
  });
  assert.deepEqual(await recoverPayMongoPaymentMethod(payment.id), { updated: false, recoverable: true, methodType: "gcash" });
  assert.equal(updates.mock.calls.length, 0);
  assert.equal(audit.mock.calls.length, 0);
  assert.deepEqual(await recoverPayMongoPaymentMethod(payment.id, { dryRun: false }), { updated: true, methodType: "gcash" });
  assert.equal(payment.status, "VERIFIED");
  assert.equal(payment.amountPaid, 200);
  assert.equal(payment.paymongoPaymentMethodType, "gcash");
  assert.equal(audit.mock.calls.length, 1);
  assert.deepEqual(await recoverPayMongoPaymentMethod(payment.id, { dryRun: false }), { updated: false, skipped: true });
  assert.equal(request.mock.calls.length, 2, "Already recovered methods must not hit the provider again.");
});

test("QR recovery can enrich a known QR rail with the gateway's actual payer institution", async t => {
  const { payment } = setup(t, { paymongoPaymentMethodType: "qrph" });
  replace(t, globalThis, "fetch", async () => ({ ok: true, json: async () => ({ data: { id: "pay_fixture", attributes: {
    amount: 20_000, currency: "PHP", status: "paid", source: { type: "qrph", provider: { bank_institution_code: "GXCHPHM2XXX" } },
  } } }) }));
  assert.equal((await recoverPayMongoPaymentMethod(payment.id, { dryRun: false })).methodType, "qrph_gxchphm2xxx");
});

test("mismatched amount, currency, status, or payment ID never changes recorded data", async t => {
  const { payment, updates } = setup(t);
  for (const patch of [{ amount: 19_999 }, { currency: "USD" }, { status: "failed" }, { source: {} }, { id: "pay_other" }]) {
    replace(t, globalThis, "fetch", async () => ({ ok: true, json: async () => ({ data: {
      id: patch.id ?? "pay_fixture", attributes: { amount: 20_000, currency: "PHP", status: "paid", source: { type: "paymaya" }, ...patch },
    } }) }));
    await assert.rejects(recoverPayMongoPaymentMethod(payment.id, { dryRun: false }), { statusCode: 409 });
  }
  assert.equal(updates.mock.calls.length, 0);
});
