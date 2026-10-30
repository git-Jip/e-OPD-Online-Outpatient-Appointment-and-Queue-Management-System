import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/config/prisma.js";
import { env } from "../../src/config/env.js";
import { recordPaymentSchema } from "../../src/common/validators/operationsSchemas.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { ensureConsultationCharge } from "../../src/services/consultationBillingService.js";
import { recordSecretaryPayment } from "../../src/services/staffOperationsService.js";
import { listPatientPayments } from "../../src/services/paymentService.js";

// This test only runs in the owned database made by the disposable runner.
const database = new URL(env.DATABASE_URL);
assert.equal(env.NODE_ENV, "test");
assert.ok(["localhost", "127.0.0.1"].includes(database.hostname));
assert.match(database.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
assert.equal(Boolean(env.PHILSMS_API_TOKEN), false);

const stamp = randomUUID().slice(0, 8);
const input = (overrides = {}) => recordPaymentSchema.parse({
  subtotal: 900, totalDiscount: 100, amountPaid: 0, method: "CASH",
  lineItems: [], ...overrides,
});
const payment = (appointmentId) => prisma.paymentRecord.findUniqueOrThrow({
  where: { appointmentId }, include: { lineItems: { orderBy: { sortOrder: "asc" } } },
});

try {
  await ensureSystemRoles();
  const roles = Object.fromEntries((await prisma.role.findMany()).map((role) => [role.code, role.id]));
  const account = (kind) => ({ email: `save-charges-${kind}-${stamp}@eopd.test`, roleId: roles[kind], termsAcceptedAt: new Date(), termsVersion: "1.0" });
  const doctor = await prisma.user.create({ data: {
    ...account("DOCTOR"), doctor: { create: {
      firstName: "Charges", lastName: "Doctor", contactNumber: "09170000001",
      licenseNumber: `CHARGES-${stamp}`, specialization: "INTERNAL MEDICINE",
    } },
  }, include: { doctor: true } });
  const otherDoctor = await prisma.user.create({ data: {
    ...account("DOCTOR"), email: `save-charges-other-${stamp}@eopd.test`, doctor: { create: {
      firstName: "Other", lastName: "Doctor", contactNumber: "09170000002",
      licenseNumber: `CHARGES-OTHER-${stamp}`, specialization: "INTERNAL MEDICINE",
    } },
  }, include: { doctor: true } });
  const secretary = await prisma.user.create({ data: {
    ...account("DOCTOR_SECRETARY"), doctorSecretary: { create: {
      firstName: "Charges", lastName: "Secretary", contactNumber: "09170000003",
      employeeNumber: `CHARGES-${stamp}`, assignedDoctorId: doctor.doctor.id,
    } },
  } });
  const patient = await prisma.user.create({ data: {
    ...account("PATIENT"), patient: { create: {
      firstName: "Charges", lastName: "Patient", contactNumber: "09170000004",
      addressLine: "Fixture address", dateOfBirth: new Date("1990-01-01"),
    } },
  }, include: { patient: true } });
  const rule = (code, name, amount, doctorId = doctor.doctor.id) => prisma.doctorServicePriceRule.create({ data: {
    doctorId, code, name, amount, createdById: doctor.id, updatedById: doctor.id,
  } });
  const base = await rule("OPD_CONSULTATION", "Consultation", 500);
  const service = await rule("WOUND_DRESSING", "Wound dressing", 200);
  const foreignService = await rule("OTHER_SERVICE", "Other doctor's service", 999, otherDoctor.doctor.id);
  const inactiveService = await rule("INACTIVE_SERVICE", "Inactive service", 300);
  await prisma.doctorServicePriceRule.update({ where: { id: inactiveService.id }, data: { isActive: false } });
  const createVisit = async (index) => {
    const visit = await prisma.appointment.create({ data: {
      patientId: patient.patient.id, doctorId: doctor.doctor.id, bookedById: patient.id,
      appointmentDate: new Date(`2098-04-${String(index + 10).padStart(2, "0")}T00:00:00Z`),
      startTime: "09:00", endTime: "09:30", source: "ONLINE", bookingPath: "APPOINTMENT",
      status: "COMPLETED", diagnosis: "Fixture consultation", completedAt: new Date(),
    } });
    await prisma.$transaction((transaction) => ensureConsultationCharge(transaction, doctor.id, visit.id));
    return visit;
  };
  const first = await createVisit(0);
  const noExtras = await createVisit(1);
  const guarded = await createVisit(2);
  const discounted = await createVisit(3);
  assert.equal((await payment(first.id)).isPosted, false);
  assert.deepEqual(await listPatientPayments(patient.id), [], "Prepared consultation charges are private until Save charges.");
  await prisma.$transaction((transaction) => ensureConsultationCharge(transaction, doctor.id, first.id));
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: first.id } }), 1);

  const prepared = input({
    servicePriceRuleId: base.id,
    // Deliberately false client price and subtotal; the server owns price math.
    subtotal: 99999,
    lineItems: [{ label: "Tampered label", amount: 1, quantity: 2, servicePriceRuleId: service.id }],
  });
  const saved = await recordSecretaryPayment(secretary.id, first.id, prepared);
  assert.equal(saved.isPosted, true);
  assert.equal(saved.subtotal, 900);
  assert.equal(saved.totalDiscount, 100);
  assert.equal(saved.amountDue, 800);
  assert.equal(saved.amountPaid, 0);
  assert.equal(saved.status, "UNPAID");
  const extra = saved.lineItems.find((item) => item.sortOrder > 0);
  assert.equal(extra.label, "Wound dressing");
  assert.equal(extra.quantity, 2);
  assert.equal(extra.unitAmount, 200);
  assert.equal(extra.amount, 400);
  const persisted = await payment(first.id);
  assert.equal(persisted.lineItems[1].quantity, 2);
  assert.equal(Number(persisted.lineItems[1].amount), 400);
  assert.equal(await prisma.notification.count({ where: { appointmentId: first.id, title: "Your bill is ready" } }), 1);
  const visible = (await listPatientPayments(patient.id)).find((item) => item.id === saved.id);
  assert.equal(visible.amountDue, 800);
  assert.equal(visible.lineItems[1].quantity, 2);
  assert.equal(visible.lineItems[1].unitAmount, 200);

  // Reopening an existing bill must retain saved unit-price snapshots.
  await prisma.doctorServicePriceRule.update({ where: { id: service.id }, data: { amount: 350 } });
  await prisma.doctorServicePriceRule.update({ where: { id: base.id }, data: { amount: 550 } });
  const resaved = await recordSecretaryPayment(secretary.id, first.id, input({
    servicePriceRuleId: base.id,
    lineItems: [{ label: extra.label, amount: extra.unitAmount, quantity: extra.quantity }],
  }));
  assert.equal(resaved.subtotal, 900);
  assert.equal(resaved.amountDue, 800);
  assert.equal(resaved.lineItems[1].unitAmount, 200);
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: first.id } }), 1);
  assert.equal(await prisma.notification.count({ where: { appointmentId: first.id, title: "Your bill was updated" } }), 1);

  const simple = await recordSecretaryPayment(secretary.id, noExtras.id, input({
    servicePriceRuleId: base.id, subtotal: 500, totalDiscount: 0,
  }));
  assert.equal(simple.amountDue, 500, "The prepared base consultation snapshot remains unchanged.");
  assert.equal(simple.lineItems.length, 1);
  assert.equal(simple.lineItems[0].quantity, 1);

  for (const quantity of [0, -1, 1.5, 1000]) {
    assert.equal(recordPaymentSchema.safeParse({ subtotal: 500, amountPaid: 0, method: "CASH", lineItems: [{ label: "Invalid quantity", amount: 200, quantity }] }).success, false);
  }
  assert.equal(input({ lineItems: [{ label: "Legacy item", amount: 100 }] }).lineItems[0].quantity, 1);
  for (const unavailable of [foreignService, inactiveService]) {
    await assert.rejects(recordSecretaryPayment(secretary.id, guarded.id, input({
      servicePriceRuleId: base.id, totalDiscount: 0,
      lineItems: [{ label: "Unavailable", amount: 1, quantity: 1, servicePriceRuleId: unavailable.id }],
    })), (error) => error.statusCode === 400);
  }
  await assert.rejects(recordSecretaryPayment(secretary.id, guarded.id, input({
    servicePriceRuleId: base.id, subtotal: 99999, totalDiscount: 901,
    lineItems: [{ label: "Dressing", amount: 200, quantity: 2 }],
  })), (error) => error.statusCode === 400);
  assert.equal((await payment(guarded.id)).isPosted, false);
  assert.equal(await prisma.notification.count({ where: { appointmentId: guarded.id, title: "Your bill is ready" } }), 0);

  // The same item quantity calculation also works for legacy manual charges.
  const manual = await recordSecretaryPayment(secretary.id, guarded.id, input({
    subtotal: 550, totalDiscount: 0, lineItems: [{ label: "Manual adjustment", amount: 25, quantity: 2 }],
  }));
  assert.equal(manual.amountDue, 550);
  assert.equal(manual.lineItems[1].amount, 50);
  assert.equal(manual.lineItems[1].quantity, 2);
  await prisma.paymentRecord.update({ where: { id: saved.id }, data: { status: "VERIFIED", amountPaid: 800, verifiedAt: new Date() } });
  await assert.rejects(recordSecretaryPayment(secretary.id, first.id, prepared), (error) => error.statusCode === 409);
  assert.equal(Number((await payment(first.id)).amountDue), 800);
  await prisma.paymentRecord.update({ where: { id: saved.id }, data: { status: "REFUNDED" } });
  await assert.rejects(recordSecretaryPayment(secretary.id, first.id, prepared), (error) => error.statusCode === 409);
  assert.equal(Number((await payment(first.id)).amountDue), 800);
  await prisma.paymentRecord.update({ where: { id: simple.id }, data: { status: "PENDING_VERIFICATION" } });
  await assert.rejects(recordSecretaryPayment(secretary.id, noExtras.id, input({ servicePriceRuleId: base.id, subtotal: 500, totalDiscount: 0 })), (error) => error.statusCode === 409);
  const fullDiscount = await recordSecretaryPayment(secretary.id, discounted.id, input({ servicePriceRuleId: base.id, subtotal: 500, totalDiscount: 500 }));
  assert.equal(fullDiscount.amountDue, 0);
  assert.equal(fullDiscount.status, "VERIFIED");
  assert.equal(fullDiscount.method, "FULL_DISCOUNT");
  console.log("Save charges: hidden prepared bill, single publication, service quantities, server prices, saved snapshots, patient itemization and payment locks passed.");
} finally {
  await prisma.$disconnect();
}
