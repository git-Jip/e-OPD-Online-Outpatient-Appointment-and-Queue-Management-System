import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const stamp = Date.now().toString().slice(-8);
const password = "SecretaryRequests123!";
const patientEmail = `secretary-request-patient-${stamp}@eopd.test`;
const doctorEmail = `secretary-request-doctor-${stamp}@eopd.test`;
const otherDoctorEmail = `secretary-request-other-doctor-${stamp}@eopd.test`;
const secretaryEmail = `secretary-request-secretary-${stamp}@eopd.test`;
const otherSecretaryEmail = `secretary-request-other-secretary-${stamp}@eopd.test`;

let server;
let baseUrl;
let patientUserId;
let doctorUserId;
let otherDoctorUserId;
let secretaryUserId;
let otherSecretaryUserId;
let priceRuleId;

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const body = await response.json();

  if (!response.ok) {
    throw new Error(`${response.status}: ${body.message}`);
  }

  return body;
}

async function uploadMedicalDocument(
  requestId,
  headers,
  fileName = "medical-certificate.pdf",
) {
  const form = new FormData();
  form.append(
    "document",
    new Blob(["Prepared medical certificate"], { type: "application/pdf" }),
    fileName,
  );

  const response = await fetch(
    `${baseUrl}/doctor/medical-requests/${requestId}/document`,
    {
      method: "POST",
      headers,
      body: form,
    },
  );
  const body = await response.json();

  if (!response.ok) {
    throw new Error(`${response.status}: ${body.message}`);
  }

  return body;
}

async function downloadPatientDocument(requestId, headers) {
  const response = await fetch(
    `${baseUrl}/patient/medical-requests/${requestId}/document`,
    { headers },
  );

  if (!response.ok) {
    const body = await response.json();
    throw new Error(`${response.status}: ${body.message}`);
  }

  return response.arrayBuffer();
}

try {
  await ensureSystemRoles();
  const [patientRole, doctorRole, secretaryRole] = await Promise.all([
    prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR_SECRETARY" } }),
  ]);
  const passwordHash = await hash(password, 4);

  const patientUser = await prisma.user.create({
    data: {
      email: patientEmail,
      passwordHash,
      roleId: patientRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "Secretary",
          lastName: "Patient",
          contactNumber: `0917${stamp}`,
          addressLine: "Balayan, Batangas",
          dateOfBirth: new Date("1996-04-12T00:00:00.000Z"),
        },
      },
    },
    include: { patient: true },
  });
  patientUserId = patientUser.id;

  const doctorUser = await prisma.user.create({
    data: {
      email: doctorEmail,
      passwordHash,
      roleId: doctorRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctor: {
        create: {
          firstName: "Assigned",
          lastName: "Doctor",
          contactNumber: `0918${stamp}`,
          licenseNumber: `SEC-MR-DOC-${stamp}`,
          specialization: "General Medicine",
          roomNumber: "OPD-2",
        },
      },
    },
    include: { doctor: true },
  });
  doctorUserId = doctorUser.id;

  const otherDoctorUser = await prisma.user.create({
    data: {
      email: otherDoctorEmail,
      passwordHash,
      roleId: doctorRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctor: {
        create: {
          firstName: "Other",
          lastName: "Doctor",
          contactNumber: `0919${stamp}`,
          licenseNumber: `SEC-MR-OTHER-${stamp}`,
          specialization: "Internal Medicine",
          roomNumber: "OPD-3",
        },
      },
    },
    include: { doctor: true },
  });
  otherDoctorUserId = otherDoctorUser.id;

  const secretaryUser = await prisma.user.create({
    data: {
      email: secretaryEmail,
      passwordHash,
      roleId: secretaryRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctorSecretary: {
        create: {
          assignedDoctorId: doctorUser.doctor.id,
          employeeNumber: `SEC-MR-${stamp}`,
          firstName: "Assigned",
          lastName: "Secretary",
          contactNumber: `0920${stamp}`,
        },
      },
    },
  });
  secretaryUserId = secretaryUser.id;

  const otherSecretaryUser = await prisma.user.create({
    data: {
      email: otherSecretaryEmail,
      passwordHash,
      roleId: secretaryRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctorSecretary: {
        create: {
          assignedDoctorId: otherDoctorUser.doctor.id,
          employeeNumber: `SEC-MR-OTHER-${stamp}`,
          firstName: "Other",
          lastName: "Secretary",
          contactNumber: `0921${stamp}`,
        },
      },
    },
  });
  otherSecretaryUserId = otherSecretaryUser.id;

  const priceRule = await prisma.servicePriceRule.create({
    data: {
      code: `SEC-CONSULT-${stamp}`,
      name: "Secretary consultation",
      amount: 600,
      createdById: secretaryUserId,
      updatedById: secretaryUserId,
    },
  });
  priceRuleId = priceRule.id;

  const appointment = await prisma.appointment.create({
    data: {
      patientId: patientUser.patient.id,
      doctorId: doctorUser.doctor.id,
      appointmentDate: new Date("2026-08-20T00:00:00.000Z"),
      startTime: "09:00",
      endTime: "09:30",
      reasonForVisit: "Medical certificate request",
      source: "ONLINE",
      status: "CONFIRMED",
      bookedById: patientUser.id,
    },
  });

  const otherAppointment = await prisma.appointment.create({
    data: {
      patientId: patientUser.patient.id,
      doctorId: otherDoctorUser.doctor.id,
      appointmentDate: new Date("2026-08-21T00:00:00.000Z"),
      startTime: "10:00",
      endTime: "10:30",
      reasonForVisit: "Other doctor request",
      source: "ONLINE",
      status: "CONFIRMED",
      bookedById: patientUser.id,
    },
  });

  const visibleRequest = await prisma.medicalRequest.create({
    data: {
      patientId: patientUser.patient.id,
      appointmentId: appointment.id,
      requestType: "MEDICAL_CERTIFICATE",
      purpose: "School requirement",
      details: "Please prepare a medical certificate.",
      preferredDate: new Date("2026-08-22T00:00:00.000Z"),
    },
  });

  const scopedOutRequest = await prisma.medicalRequest.create({
    data: {
      patientId: patientUser.patient.id,
      appointmentId: otherAppointment.id,
      requestType: "MEDICAL_ABSTRACT",
      purpose: "Insurance requirement",
      details: "This belongs to another doctor's secretary.",
    },
  });

  const rejectableRequest = await prisma.medicalRequest.create({
    data: {
      patientId: patientUser.patient.id,
      appointmentId: appointment.id,
      requestType: "OTHER",
      purpose: "Custom request",
      details: "Please specify: Referral note",
    },
  });

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  const secretaryLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: secretaryEmail, password }),
  });
  const secretaryHeaders = {
    Authorization: `Bearer ${secretaryLogin.accessToken}`,
  };

  const doctorLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: doctorEmail, password }),
  });
  const doctorHeaders = {
    Authorization: `Bearer ${doctorLogin.accessToken}`,
  };

  await assert.rejects(
    request("/doctor/medical-requests", {
      headers: doctorHeaders,
    }),
    /403: You do not have permission to access this page/,
  );
  await assert.rejects(
    request("/doctor/payments", {
      headers: doctorHeaders,
    }),
    /403: You do not have permission to access this page/,
  );
  await assert.rejects(
    request("/doctor/price-rules", {
      headers: doctorHeaders,
    }),
    /403: You do not have permission to access this page/,
  );

  const priceRules = await request("/doctor/price-rules", {
    headers: secretaryHeaders,
  });
  assert.equal(
    priceRules.priceRules.some((rule) => rule.id === priceRuleId),
    true,
  );

  const recordedPayment = await request(
    `/doctor/appointments/${appointment.id}/payment`,
    {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify({
        servicePriceRuleId: priceRuleId,
        subtotal: 600,
        totalDiscount: 50,
        amountPaid: 550,
        method: "E_WALLET",
        paymentProvider: "GCash",
        externalReference: `SEC-PAY-${stamp}`,
      }),
    },
  );
  assert.equal(recordedPayment.payment.status, "PENDING_VERIFICATION");
  assert.equal(recordedPayment.payment.servicePriceRule.id, priceRuleId);

  const listedPayments = await request(
    "/doctor/payments?status=PENDING_VERIFICATION",
    { headers: secretaryHeaders },
  );
  assert.equal(
    listedPayments.payments.some(
      (paymentRecord) => paymentRecord.id === recordedPayment.payment.id,
    ),
    true,
  );

  await assert.rejects(
    request(`/doctor/appointments/${otherAppointment.id}/payment`, {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify({
        servicePriceRuleId: priceRuleId,
        subtotal: 600,
        totalDiscount: 0,
        amountPaid: 600,
        method: "CASH",
        paymentProvider: "",
        externalReference: "",
      }),
    }),
    /404: Appointment not found/,
  );

  const verifiedPayment = await request(
    `/doctor/payments/${recordedPayment.payment.id}/verify`,
    {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "VERIFIED", rejectionReason: "" }),
    },
  );
  assert.equal(verifiedPayment.payment.status, "VERIFIED");

  const listed = await request("/doctor/medical-requests", {
    headers: secretaryHeaders,
  });
  assert.equal(
    listed.requests.some((requestRecord) => requestRecord.id === visibleRequest.id),
    true,
  );
  assert.equal(
    listed.requests.some((requestRecord) => requestRecord.id === scopedOutRequest.id),
    false,
  );

  await assert.rejects(
    request(`/doctor/medical-requests/${scopedOutRequest.id}`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "IN_REVIEW" }),
    }),
    /404: Medical request not found/,
  );

  await assert.rejects(
    request(`/doctor/medical-requests/${visibleRequest.id}`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "READY_FOR_RELEASE" }),
    }),
    /409: Medical request cannot change/,
  );
  await assert.rejects(
    uploadMedicalDocument(visibleRequest.id, secretaryHeaders),
    /409: Start review before uploading/,
  );

  const inReview = await request(`/doctor/medical-requests/${visibleRequest.id}`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "IN_REVIEW" }),
  });
  assert.equal(inReview.request.status, "IN_REVIEW");
  assert.equal(Boolean(inReview.request.reviewedAt), true);

  await assert.rejects(
    request(`/doctor/medical-requests/${visibleRequest.id}`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "READY_FOR_RELEASE" }),
    }),
    /409: Upload the prepared document/,
  );

  const ready = await uploadMedicalDocument(visibleRequest.id, secretaryHeaders);
  assert.equal(ready.request.status, "READY_FOR_RELEASE");
  assert.equal(ready.request.document.fileName, "medical-certificate.pdf");

  const removedDocument = await request(
    `/doctor/medical-requests/${visibleRequest.id}/document`,
    {
      method: "DELETE",
      headers: secretaryHeaders,
    },
  );
  assert.equal(removedDocument.request.status, "IN_REVIEW");
  assert.equal(removedDocument.request.document, null);

  const replacementReady = await uploadMedicalDocument(
    visibleRequest.id,
    secretaryHeaders,
    "updated-medical-certificate.pdf",
  );
  assert.equal(replacementReady.request.status, "READY_FOR_RELEASE");
  assert.equal(
    replacementReady.request.document.fileName,
    "updated-medical-certificate.pdf",
  );

  const released = await request(`/doctor/medical-requests/${visibleRequest.id}`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({ status: "RELEASED" }),
  });
  assert.equal(released.request.status, "RELEASED");
  assert.equal(Boolean(released.request.releasedAt), true);

  await assert.rejects(
    request(`/doctor/medical-requests/${rejectableRequest.id}`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "REJECTED", rejectionReason: "" }),
    }),
    /400: Please check the submitted information/,
  );

  const rejected = await request(`/doctor/medical-requests/${rejectableRequest.id}`, {
    method: "PATCH",
    headers: secretaryHeaders,
    body: JSON.stringify({
      status: "REJECTED",
      rejectionReason: "The selected document type is not available.",
    }),
  });
  assert.equal(rejected.request.status, "REJECTED");
  assert.equal(
    rejected.request.rejectionReason,
    "The selected document type is not available.",
  );

  const patientLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: patientEmail, password }),
  });
  const patientHeaders = { Authorization: `Bearer ${patientLogin.accessToken}` };
  const patientRequests = await request("/patient/medical-requests", {
    headers: patientHeaders,
  });
  const patientReleasedRequest = patientRequests.requests.find(
    (requestRecord) => requestRecord.id === visibleRequest.id,
  );
  assert.equal(
    patientReleasedRequest.document.fileName,
    "updated-medical-certificate.pdf",
  );

  const downloadedDocument = await downloadPatientDocument(
    visibleRequest.id,
    patientHeaders,
  );
  assert.equal(downloadedDocument.byteLength > 0, true);

  const patientRejectedRequest = patientRequests.requests.find(
    (requestRecord) => requestRecord.id === rejectableRequest.id,
  );
  assert.equal(patientRejectedRequest.status, "REJECTED");
  assert.equal(
    patientRejectedRequest.rejectionReason,
    "The selected document type is not available.",
  );

  console.log(
    "Secretary medical request scoping, document upload, release, rejection, and patient download are correct.",
  );
} finally {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  if (patientUserId) {
    await prisma.notification.deleteMany({
      where: { userId: patientUserId },
    });
    const patient = await prisma.patient.findUnique({
      where: { userId: patientUserId },
      select: { id: true },
    });

    if (patient) {
      const uploadedDocuments = await prisma.medicalRequest.findMany({
        where: { patientId: patient.id },
        select: { documentStoragePath: true },
      });

      for (const document of uploadedDocuments) {
        if (document.documentStoragePath) {
          await fs.unlink(document.documentStoragePath).catch(() => {});
        }
      }

      await prisma.medicalRequest.deleteMany({
        where: { patientId: patient.id },
      });
      await prisma.appointment.deleteMany({
        where: { patientId: patient.id },
      });
    }
  }

  if (priceRuleId) {
    await prisma.servicePriceRule.deleteMany({ where: { id: priceRuleId } });
  }

  for (const userId of [
    secretaryUserId,
    otherSecretaryUserId,
    patientUserId,
    doctorUserId,
    otherDoctorUserId,
  ].filter(Boolean)) {
    await prisma.user.deleteMany({ where: { id: userId } });
  }

  await prisma.$disconnect();
}
