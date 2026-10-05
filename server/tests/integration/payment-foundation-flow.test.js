import assert from "node:assert/strict";
import { hash } from "bcryptjs";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { cancelPatientMedicalRequest } from "../../src/services/medicalRequestService.js";
import {
  recordSecretaryMedicalRequestPayment,
  recordSecretaryPayment,
  verifySecretaryPayment,
} from "../../src/services/staffOperationsService.js";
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
    where: { medicalRequestId: { in: medicalRequestIds } },
  });
  await prisma.medicalRequest.deleteMany({
    where: { id: { in: medicalRequestIds } },
  });
  await cleanUpFixtures({ prefix, createdUserIds, doctorId });
}
