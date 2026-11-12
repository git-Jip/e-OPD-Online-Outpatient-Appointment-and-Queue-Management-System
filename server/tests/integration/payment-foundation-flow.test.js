import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { cancelPatientMedicalRequest } from "../../src/services/medicalRequestService.js";
import {
  recordSecretaryMedicalRequestPayment,
  recordSecretaryPayment,
  listSecretaryPaymentHistory,
  verifySecretaryPayment,
} from "../../src/services/staffOperationsService.js";
import { createDoctorDiscountRule, removeDoctorDiscountRule, updateDoctorDiscountRule } from "../../src/services/doctorDiscountRuleService.js";
import {
  cleanUpFixtures,
  seedPersonnel,
} from "./support/patient-directory-archive-fixtures.js";
import { withForcedAuditFailure } from "./support/posted-bill-audit-failure.js";

const stamp = Date.now().toString().slice(-8);
const prefix = `payment-foundation-${stamp}`;
const password = "PaymentFoundation123!";
const createdUserIds = [];
const medicalRequestIds = [];
const discountRuleIds = [];
let doctorId;

async function main() {
  await ensureSystemRoles();
  const seeded = await seedPersonnel({
    stamp, password,
    doctorEmail: `${prefix}-doctor@eopd.test`,
    staffEmail: `${prefix}-staff@eopd.test`,
    secretaryEmail: `${prefix}-secretary@eopd.test`,
    adminEmail: `${prefix}-admin@eopd.test`,
  });
  createdUserIds.push(...seeded.createdUserIds);
  doctorId = seeded.doctorId;
  const secretary = await prisma.user.findUniqueOrThrow({
    where: { email: `${prefix}-secretary@eopd.test` },
  });
  const patientRole = await prisma.role.findUniqueOrThrow({
    where: { code: "PATIENT" },
  });
  const patient = await prisma.user.create({
    data: {
      email: `${prefix}-patient@eopd.test`,
      passwordHash: await hash(password, 4),
      roleId: patientRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "Discount",
          lastName: "Patient",
          contactNumber: `0955${stamp}`,
          addressLine: "Poblacion, Balayan, Batangas",
          dateOfBirth: new Date("1990-01-01T00:00:00.000Z"),
        },
      },
    },
    include: { patient: true },
  });
  createdUserIds.push(patient.id);
  const date = new Date(`${getBusinessDateText()}T00:00:00.000Z`);
  async function appointment(startTime, endTime) {
    return prisma.appointment.create({
      data: {
        patientId: patient.patient.id,
        doctorId,
        appointmentDate: date,
        startTime,
        endTime,
        source: "ONLINE",
        bookingPath: "APPOINTMENT",
        status: "COMPLETED",
        bookedById: patient.id,
        completedAt: new Date(),
      },
    });
  }
  const consultation = await appointment("08:00", "08:30");
  const medicalAppointment = await appointment("08:30", "09:00");
  const failedAppointment = await appointment("09:00", "09:30");
  const reviewAppointment = await appointment("09:30", "10:00");
  const namedDiscountAppointment = await appointment("10:00", "10:30");
  const input = {
    servicePriceRuleId: "",
    subtotal: 250,
    totalDiscount: 250,
    amountPaid: 0,
    method: "CASH",
    paymentProvider: "",
    externalReference: "",
    lineItems: [],
  };

  const settledConsultation = await recordSecretaryPayment(
    secretary.id, consultation.id, input,
  );
  assert.equal(settledConsultation.status, "VERIFIED");
  assert.equal(settledConsultation.method, "FULL_DISCOUNT");
  assert.equal(settledConsultation.amountPaid, 0);
  assert.equal(settledConsultation.amountDue, 0);
  const consultationBill = await prisma.paymentRecord.findUniqueOrThrow({
    where: { appointmentId: consultation.id },
  });
  assert.equal(consultationBill.paidAt, null);
  assert.equal(consultationBill.paymongoCheckoutSessionId, null);
  assert.equal(await prisma.auditTrail.count({
    where: {
      action: "PAYMENT_FULL_DISCOUNT_SETTLED",
      entityId: consultationBill.id,
    },
  }), 1);

  const medicalRequest = await prisma.medicalRequest.create({
    data: {
      patientId: patient.patient.id,
      appointmentId: medicalAppointment.id,
      requestType: "MEDICAL_CERTIFICATE",
      status: "READY_FOR_RELEASE",
      purpose: "Full discount release eligibility",
    },
  });
  medicalRequestIds.push(medicalRequest.id);
  const settledMedical = await recordSecretaryMedicalRequestPayment(
    secretary.id, medicalRequest.id, input,
  );
  assert.equal(settledMedical.status, "VERIFIED");
  assert.equal(settledMedical.method, "FULL_DISCOUNT");
  assert.equal(settledMedical.amountPaid, 0);
  const medicalBill = await prisma.paymentRecord.findUniqueOrThrow({
    where: { medicalRequestId: medicalRequest.id },
  });
  assert.equal(medicalBill.paidAt, null);
  assert.equal(await prisma.auditTrail.count({
    where: { action: "PAYMENT_FULL_DISCOUNT_SETTLED", entityId: medicalBill.id },
  }), 1);

  const actor = { actorUserId: secretary.id, actorRole: "DOCTOR_SECRETARY" };
  const namedRule = await createDoctorDiscountRule(actor, {
    name: "Senior Citizen", valueType: "PERCENTAGE", value: 20,
  });
  discountRuleIds.push(namedRule.id);
  const globalRule = await prisma.discountRule.create({
    data: {
      name: "Global discount", code: `GLOBAL-TEST-${stamp}`,
      valueType: "PERCENTAGE", value: 20, createdById: secretary.id,
    },
  });
  discountRuleIds.push(globalRule.id);

  const namedInput = { ...input, subtotal: 250.03, totalDiscount: 50.01, discountRuleId: namedRule.id };
  await assert.rejects(
    recordSecretaryPayment(secretary.id, namedDiscountAppointment.id, { ...namedInput, discountRuleId: globalRule.id }),
    /active discount for your assigned doctor/,
  );
  await assert.rejects(
    recordSecretaryPayment(secretary.id, namedDiscountAppointment.id, { ...namedInput, totalDiscount: 50 }),
    /charges or discount changed/,
  );
  const namedBill = await recordSecretaryPayment(secretary.id, namedDiscountAppointment.id, namedInput);
  assert.equal(namedBill.amountDue, 200.02);
  assert.deepEqual(namedBill.appliedDiscount, { id: namedRule.id, name: "Senior Citizen", amount: 50.01 });

  await updateDoctorDiscountRule(actor, namedRule.id, { name: "Updated senior discount", valueType: "FIXED_AMOUNT", value: 75 });
  const namedMedicalRequest = await prisma.medicalRequest.create({
    data: {
      patientId: patient.patient.id, appointmentId: medicalAppointment.id,
      requestType: "OTHER", purpose: "Named medical request discount",
    },
  });
  medicalRequestIds.push(namedMedicalRequest.id);
  const namedMedicalBill = await recordSecretaryMedicalRequestPayment(secretary.id, namedMedicalRequest.id, {
    ...input, subtotal: 50, totalDiscount: 50, discountRuleId: namedRule.id,
  });
  assert.equal(namedMedicalBill.method, "FULL_DISCOUNT");
  assert.deepEqual(namedMedicalBill.appliedDiscount, { id: namedRule.id, name: "Updated senior discount", amount: 50 });

  await removeDoctorDiscountRule(actor, namedRule.id);
  await assert.rejects(
    recordSecretaryPayment(secretary.id, namedDiscountAppointment.id, namedInput),
    /active discount for your assigned doctor/,
  );
  const settledNamedBill = await recordSecretaryPayment(secretary.id, namedDiscountAppointment.id, {
    ...input, subtotal: 250.03, totalDiscount: 50.01, amountPaid: 200.02,
  });
  assert.equal(settledNamedBill.status, "VERIFIED");
  assert.deepEqual(settledNamedBill.appliedDiscount, namedBill.appliedDiscount);
  const history = await listSecretaryPaymentHistory(secretary.id, { page: 1, pageSize: 10, type: "ALL", search: "" });
  assert.deepEqual(history.payments.find((bill) => bill.id === namedBill.id).appliedDiscount, namedBill.appliedDiscount);

  const cancellableRequest = await prisma.medicalRequest.create({
    data: {
      patientId: patient.patient.id,
      appointmentId: medicalAppointment.id,
      requestType: "OTHER",
      purpose: "Checkout history retention",
      status: "PENDING",
    },
  });
  medicalRequestIds.push(cancellableRequest.id);
  const cancellableBill = await prisma.paymentRecord.create({
    data: {
      medicalRequestId: cancellableRequest.id,
      subtotal: 250,
      amountDue: 250,
      method: "ONLINE",
      status: "UNPAID",
      isPosted: true,
    },
  });
  await prisma.paymentCheckoutSession.create({
    data: {
      paymentId: cancellableBill.id,
      gatewaySessionId: `checkout-cancel-${stamp}`,
      lifecycle: "LEGACY_UNVERIFIED",
    },
  });
  await assert.rejects(
    cancelPatientMedicalRequest(patient.id, cancellableRequest.id, "Changed mind"),
    /payment activity that must be resolved/,
  );
  assert.equal((await prisma.medicalRequest.findUniqueOrThrow({
    where: { id: cancellableRequest.id },
  })).status, "PENDING");
  assert.equal(await prisma.paymentCheckoutSession.count({
    where: { paymentId: cancellableBill.id },
  }), 1);

  await withForcedAuditFailure(prisma, "PAYMENT_RECORDED", async () => {
    await assert.rejects(
      recordSecretaryPayment(secretary.id, failedAppointment.id, {
        ...input, totalDiscount: 0,
      }),
      /Forced PAYMENT_RECORDED audit failure/,
    );
  });
  assert.equal(await prisma.paymentRecord.findUnique({
    where: { appointmentId: failedAppointment.id },
  }), null);

  const reviewBill = await prisma.paymentRecord.create({
    data: {
      appointmentId: reviewAppointment.id,
      subtotal: 250,
      amountDue: 250,
      amountPaid: 250,
      method: "CASH",
      status: "PENDING_VERIFICATION",
      isPosted: true,
    },
  });
  await withForcedAuditFailure(prisma, "PAYMENT_VERIFIED", async () => {
    await assert.rejects(
      verifySecretaryPayment(secretary.id, reviewBill.id, {
        status: "VERIFIED", rejectionReason: "",
      }),
      /Forced PAYMENT_VERIFIED audit failure/,
    );
  });
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: reviewBill.id },
  })).status, "PENDING_VERIFICATION");
  console.log("Payment foundation and atomic audit flow passed.");
}

try {
  await main();
} finally {
  await prisma.paymentRecord.deleteMany({
    where: { discounts: { some: { discountRuleId: { in: discountRuleIds } } } },
  });
  await prisma.discountRule.deleteMany({ where: { id: { in: discountRuleIds } } });
  await prisma.paymentRecord.deleteMany({
    where: { medicalRequestId: { in: medicalRequestIds } },
  });
  await prisma.medicalRequest.deleteMany({
    where: { id: { in: medicalRequestIds } },
  });
  await cleanUpFixtures({ prefix, createdUserIds, doctorId });
}
