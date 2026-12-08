import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

process.env.PAYMONGO_SECRET_KEY = `sk_test_${"fixture".repeat(4)}`;
process.env.STORAGE_DRIVER = "local";
const { prisma } = await import("../../src/config/prisma.js");
const { env } = await import("../../src/config/env.js");
const { ensureSystemRoles } = await import("../../src/services/roleService.js");
const { syncPatientOnlinePayment, recoverPayMongoPaymentMethod } = await import("../../src/services/paymentService.js");
const { paymentMethodLabel } = await import("../../../shared/paymentMethods.js");
assert.equal(env.NODE_ENV, "test");
assert.match(new URL(env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
const originalFetch = globalThis.fetch;
const gatewayPayments = new Map();
const sessions = new Map();
let count = 0;

try {
  await ensureSystemRoles();
  const roles = Object.fromEntries((await prisma.role.findMany()).map(role => [role.code, role.id]));
  const patientUser = await prisma.user.create({ data: {
    email: `${randomUUID()}@eopd.test`, roleId: roles.PATIENT, status: "ACTIVE", emailVerifiedAt: new Date(),
    termsAcceptedAt: new Date(), termsVersion: "fixture",
    patient: { create: { firstName: "Fictional", lastName: "Patient", contactNumber: "09123456789", addressLine: "Fixture address", dateOfBirth: new Date("1990-01-01") } },
  }, include: { patient: true } });
  const doctorUser = await prisma.user.create({ data: {
    email: `${randomUUID()}@eopd.test`, roleId: roles.DOCTOR, status: "ACTIVE", emailVerifiedAt: new Date(),
    termsAcceptedAt: new Date(), termsVersion: "fixture",
    doctor: { create: { firstName: "Sample", lastName: "Doctor", contactNumber: "09123456788", licenseNumber: randomUUID(), specialization: "Internal Medicine" } },
  }, include: { doctor: true } });
  globalThis.fetch = async (url, options) => {
    assert.equal(options?.method ?? "GET", "GET", "These checks must never create a payment or checkout.");
    const resource = String(url).split("/").at(-1);
    const data = sessions.get(resource) ?? gatewayPayments.get(resource);
    assert.ok(data, "Only mocked gateway resources may be accessed.");
    return { ok: true, status: 200, json: async () => ({ data }) };
  };

  for (const [source, method, label] of [
    [{ type: "gcash" }, "E_WALLET", "GCash"],
    [{ type: "paymaya" }, "E_WALLET", "Maya"],
    [{ type: "grab_pay" }, "E_WALLET", "GrabPay"],
    [{ type: "card" }, "CARD", "Card"],
    [{ type: "qrph", provider: { bank_institution_code: "GXCHPHM2XXX" } }, "ONLINE", "GCash (QR Ph)"],
    [{ type: "qrph" }, "ONLINE", "QR Ph"],
  ]) {
    const visit = await prisma.appointment.create({ data: {
      patientId: patientUser.patient.id, doctorId: doctorUser.doctor.id,
      appointmentDate: new Date("2026-12-01"), startTime: `${String(8 + count).padStart(2, "0")}:00`,
      endTime: `${String(8 + count).padStart(2, "0")}:30`, bookingPath: "APPOINTMENT", source: "ONLINE", status: "COMPLETED", bookedById: patientUser.id,
    } });
    const sessionId = `cs_${randomUUID()}`;
    const paymentId = `pay_${randomUUID()}`;
    const bill = await prisma.paymentRecord.create({ data: {
      appointmentId: visit.id, subtotal: 200, amountDue: 200, amountPaid: 0, method: "ONLINE",
      status: "UNPAID", isPosted: true, billRevision: 1, paymongoCheckoutSessionId: sessionId,
    } });
    await prisma.paymentCheckoutSession.create({ data: {
      paymentId: bill.id, gatewaySessionId: sessionId, expectedAmountCentavos: 20_000,
      expectedCurrency: "PHP", billRevision: 1, lifecycle: "ACTIVE",
    } });
    const gatewayPayment = { id: paymentId, type: "payment", attributes: {
      amount: 20_000, currency: "PHP", status: "paid", paid_at: Math.floor(Date.now() / 1000), source,
    } };
    gatewayPayments.set(paymentId, gatewayPayment);
    sessions.set(sessionId, { id: sessionId, type: "checkout_session", attributes: { status: "paid", metadata: {}, payments: [gatewayPayment] } });
    await syncPatientOnlinePayment(patientUser.id, bill.id);
    let settled = await prisma.paymentRecord.findUniqueOrThrow({ where: { id: bill.id } });
    assert.equal(settled.status, "VERIFIED");
    assert.equal(settled.method, method);
    assert.equal(Number(settled.amountPaid), 200);
    assert.equal(paymentMethodLabel(settled), label);
    const notices = await prisma.notification.count({ where: { appointmentId: visit.id, title: "Online payment verified" } });
    assert.equal(notices, 1);

    // A trusted repeat status check can recover the detail for an older payment,
    // while settlement and patient notifications remain idempotent.
    await prisma.paymentRecord.update({ where: { id: bill.id }, data: { paymongoPaymentMethodType: null } });
    gatewayPayment.attributes.amount = 30_000;
    await syncPatientOnlinePayment(patientUser.id, bill.id);
    assert.equal((await prisma.paymentRecord.findUniqueOrThrow({ where: { id: bill.id } })).paymongoPaymentMethodType, null,
      "A duplicate with mismatched evidence cannot label the payment.");
    gatewayPayment.attributes.amount = 20_000;
    await syncPatientOnlinePayment(patientUser.id, bill.id);
    settled = await prisma.paymentRecord.findUniqueOrThrow({ where: { id: bill.id } });
    assert.equal(paymentMethodLabel(settled), label);
    assert.equal(await prisma.notification.count({ where: { appointmentId: visit.id, title: "Online payment verified" } }), 1);

    await prisma.paymentRecord.update({ where: { id: bill.id }, data: { paymongoPaymentMethodType: null } });
    assert.equal((await recoverPayMongoPaymentMethod(bill.id)).recoverable, true);
    assert.equal((await recoverPayMongoPaymentMethod(bill.id, { dryRun: false })).updated, true);
    const recovered = await prisma.paymentRecord.findUniqueOrThrow({ where: { id: bill.id } });
    assert.equal(paymentMethodLabel(recovered), label);
    assert.equal(Number(recovered.amountDue), 200);
    assert.equal(Number(recovered.amountPaid), 200);
    assert.equal(recovered.status, "VERIFIED");
    count++;
  }
  console.log(`PASS: ${count} real-database gateway method captures, historical recoveries, and idempotent confirmations.`);
} finally {
  globalThis.fetch = originalFetch;
  await prisma.$disconnect();
}
