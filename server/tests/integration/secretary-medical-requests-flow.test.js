import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const stamp = Date.now().toString().slice(-8);
const password = "SecretaryRequests123!";
const patientEmail = `secretary-request-patient-${stamp}@eopd.test`;
const doctorEmail = `secretary-request-doctor-${stamp}@eopd.test`;
const otherDoctorEmail = `secretary-request-other-doctor-${stamp}@eopd.test`;
const secretaryEmail = `secretary-request-secretary-${stamp}@eopd.test`;
const otherSecretaryEmail = `secretary-request-other-secretary-${stamp}@eopd.test`;
const staffEmail = `secretary-request-staff-${stamp}@eopd.test`;
const pendingAppointmentDate = new Date();
pendingAppointmentDate.setUTCDate(pendingAppointmentDate.getUTCDate() + 7);
pendingAppointmentDate.setUTCHours(0, 0, 0, 0);
const certificateIssueDate = getBusinessDateText();
const certificatePastDate = getBusinessDateText(
  new Date(Date.now() - 24 * 60 * 60 * 1000),
);
const certificateValidUntilDate = getBusinessDateText(
  new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
);

let server;
let baseUrl;
let patientUserId;
let doctorUserId;
let otherDoctorUserId;
let secretaryUserId;
let otherSecretaryUserId;
let staffUserId;
let priceRuleId;
let medicalRequestPriceRuleId;
let createdMedicalRequestPriceRule = false;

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
  metadata = {},
) {
  const form = new FormData();
  form.append(
    "document",
    new Blob(["Prepared medical certificate"], { type: "application/pdf" }),
    fileName,
  );
  if (metadata.issueDate) {
    form.append("issueDate", metadata.issueDate);
  }
  if (metadata.validUntil) {
    form.append("validUntil", metadata.validUntil);
  }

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
  const [patientRole, doctorRole, secretaryRole, staffRole] = await Promise.all([
    prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "DOCTOR_SECRETARY" } }),
    prisma.role.findUniqueOrThrow({ where: { code: "OPD_STAFF" } }),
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

  const staffUser = await prisma.user.create({
    data: {
      email: staffEmail,
      passwordHash,
      roleId: staffRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      opdStaff: {
        create: {
          employeeNumber: `SEC-MR-STAFF-${stamp}`,
          firstName: "Payment",
          lastName: "Staff",
          contactNumber: `0922${stamp}`,
          position: "Cashier",
        },
      },
    },
  });
  staffUserId = staffUser.id;

  const priceRule = await prisma.doctorServicePriceRule.create({
    data: {
      doctorId: doctorUser.doctor.id,
      code: `SEC-CONSULT-${stamp}`,
      name: "Secretary consultation",
      amount: 600,
      createdById: secretaryUserId,
      updatedById: secretaryUserId,
    },
  });
  priceRuleId = priceRule.id;

  let medicalRequestPriceRule = await prisma.servicePriceRule.findUnique({
    where: { code: "REQUEST_MEDICAL_CERTIFICATE" },
  });
  if (!medicalRequestPriceRule) {
    medicalRequestPriceRule = await prisma.servicePriceRule.create({
      data: {
        code: "REQUEST_MEDICAL_CERTIFICATE",
        name: "Medical certificate",
        amount: 200,
        createdById: secretaryUserId,
        updatedById: secretaryUserId,
      },
    });
    createdMedicalRequestPriceRule = true;
  }
  medicalRequestPriceRuleId = medicalRequestPriceRule.id;
  const doctorMedicalRequestPriceRule = await prisma.doctorServicePriceRule.create({
    data: {
      doctorId: doctorUser.doctor.id,
      code: "REQUEST_MEDICAL_CERTIFICATE",
      category: "MEDICAL_REQUEST",
      name: "Medical certificate",
      amount: 200,
      createdById: secretaryUserId,
      updatedById: secretaryUserId,
    },
  });
  medicalRequestPriceRuleId = doctorMedicalRequestPriceRule.id;

  const appointment = await prisma.appointment.create({
    data: {
      patientId: patientUser.patient.id,
      doctorId: doctorUser.doctor.id,
      appointmentDate: new Date("2026-08-20T00:00:00.000Z"),
      startTime: "09:00",
      endTime: "09:30",
      reasonForVisit: "Medical certificate request",
      source: "ONLINE",
      status: "COMPLETED",
      bookedById: patientUser.id,
      completedAt: new Date(),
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

  const pendingAppointment = await prisma.appointment.create({
    data: {
      patientId: patientUser.patient.id,
      doctorId: doctorUser.doctor.id,
      appointmentDate: pendingAppointmentDate,
      startTime: "08:00",
      endTime: "08:30",
      reasonForVisit: "Pending secretary approval",
      source: "ONLINE",
      status: "PENDING",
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
  const staffLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: staffEmail, password }),
  });
  const staffHeaders = {
    Authorization: `Bearer ${staffLogin.accessToken}`,
  };
  const patientLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: patientEmail, password }),
  });
  const patientHeaders = {
    Authorization: `Bearer ${patientLogin.accessToken}`,
  };

  const pendingAppointments = await request(
    "/doctor/appointments?status=PENDING",
    { headers: secretaryHeaders },
  );
  assert.equal(
    pendingAppointments.appointments.some(
      (item) => item.id === pendingAppointment.id,
    ),
    true,
  );

  await prisma.appointment.update({ where: { id: pendingAppointment.id }, data: { status: "CONFIRMED", confirmedAt: new Date() } });
  await assert.rejects(request(`/doctor/appointments/${pendingAppointment.id}/review`, {
    method: "PATCH", headers: secretaryHeaders, body: JSON.stringify({ status: "CONFIRMED" }),
  }), /410:/);
  const savedConfirmed = await prisma.appointment.findUniqueOrThrow({ where: { id: pendingAppointment.id }, include: { queue: true } });
  assert.equal(savedConfirmed.status, "CONFIRMED");
  assert.equal(savedConfirmed.queue, null);
  assert.equal(savedConfirmed.reviewedById, null);

  const doctorLogin = await request("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: doctorEmail, password }),
  });
  const doctorHeaders = {
    Authorization: `Bearer ${doctorLogin.accessToken}`,
  };

  const doctorRequests = await request("/doctor/medical-requests", {
    headers: doctorHeaders,
  });
  assert.equal(
    doctorRequests.requests.some((item) => item.id === visibleRequest.id),
    true,
  );
  assert.equal(
    doctorRequests.requests.some((item) => item.id === scopedOutRequest.id),
    false,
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
  assert.equal(
    priceRules.priceRules.some((rule) => rule.id === medicalRequestPriceRuleId),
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
        amountPaid: 0,
        method: "CASH",
        paymentProvider: "",
        externalReference: "",
      }),
    },
  );
  assert.equal(recordedPayment.payment.status, "UNPAID");
  assert.equal(recordedPayment.payment.amountPaid, 0);
  assert.equal(recordedPayment.payment.servicePriceRule.id, priceRuleId);
  assert.equal(recordedPayment.payment.isPosted, true);

  const listedPayments = await request(
    "/doctor/payments?status=UNPAID",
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

  await assert.rejects(
    request(`/doctor/payments/${recordedPayment.payment.id}/verify`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "VERIFIED", rejectionReason: "" }),
    }),
    /409: Only payments pending verification can be reviewed\./,
  );

  const submittedPayment = await request(
    `/doctor/appointments/${appointment.id}/payment`,
    {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify({
        servicePriceRuleId: priceRuleId,
        subtotal: 600,
        totalDiscount: 50,
        amountPaid: 550,
        method: "CASH",
        paymentProvider: "",
        externalReference: "",
      }),
    },
  );
  assert.equal(submittedPayment.payment.status, "VERIFIED");
  assert.ok(submittedPayment.payment.verifiedAt);

  await assert.rejects(
    request(`/doctor/payments/${recordedPayment.payment.id}/verify`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "VERIFIED", rejectionReason: "" }),
    }),
    /409: Only payments pending verification can be reviewed\./,
  );
  await assert.rejects(
    request(`/staff/payments/${recordedPayment.payment.id}/verify`, {
      method: "PATCH",
      headers: staffHeaders,
      body: JSON.stringify({ status: "VERIFIED", rejectionReason: "" }),
    }),
    /404: Route not found: PATCH \/api\/staff\/payments\//,
  );

  const listed = await request("/doctor/medical-requests", {
    headers: secretaryHeaders,
  });
  assert.equal(
    listed.requests.some((requestRecord) => requestRecord.id === visibleRequest.id),
    true,
  );
  assert.equal(
    listed.requests.find(
      (requestRecord) => requestRecord.id === visibleRequest.id,
    ).appointment.endTime,
    "09:30",
  );
  assert.equal(
    listed.requests.some((requestRecord) => requestRecord.id === scopedOutRequest.id),
    false,
  );

  await assert.rejects(
    request(`/doctor/medical-requests/${scopedOutRequest.id}`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({
        status: "REJECTED",
        rejectionReason: "This request belongs to another doctor.",
      }),
    }),
    /404: Medical request not found/,
  );

  await assert.rejects(
    uploadMedicalDocument(visibleRequest.id, secretaryHeaders),
    /403: You do not have permission to access this page/,
  );
  await assert.rejects(request(`/doctor/medical-requests/${visibleRequest.id}`, {
    method: "PATCH", headers: secretaryHeaders, body: JSON.stringify({ status: "IN_REVIEW" }),
  }), /400: Please check the submitted information/);
  const submittedRequest = await prisma.medicalRequest.findUniqueOrThrow({ where: { id: visibleRequest.id } });
  assert.equal(submittedRequest.status, "PENDING");
  assert.equal(submittedRequest.approvedAt, null);
  assert.equal(submittedRequest.reviewedBySecretaryId, null);

  await assert.rejects(
    request(`/doctor/medical-requests/${visibleRequest.id}`, {
      method: "PATCH",
      headers: doctorHeaders,
      body: JSON.stringify({ status: "REJECTED", rejectionReason: "No." }),
    }),
    /403: You do not have permission to access this page/,
  );

  await assert.rejects(
    uploadMedicalDocument(
      visibleRequest.id,
      doctorHeaders,
      "expired-medical-certificate.pdf",
      {
        issueDate: certificateIssueDate,
        validUntil: certificatePastDate,
      },
    ),
    /400: The valid until date cannot be earlier than the issue date\./,
  );

  const ready = await uploadMedicalDocument(visibleRequest.id, doctorHeaders);
  assert.equal(ready.request.status, "READY_FOR_RELEASE");
  assert.equal(ready.request.approvedAt, null);
  assert.equal(ready.request.reviewedBySecretary, null);
  assert.equal(ready.request.document.fileName, "medical-certificate.pdf");
  assert.equal(ready.request.document.issuedDate, certificateIssueDate);
  assert.equal(ready.request.document.validUntil, null);
  assert.equal(ready.request.document.uploadedByDoctor.name, "Assigned Doctor");
  assert.equal(ready.request.payment.status, "UNPAID");
  assert.equal(ready.request.payment.isPosted, false);
  const preparedDraft = await prisma.paymentRecord.findUniqueOrThrow({ where: { id: ready.request.payment.id } });
  assert.equal(preparedDraft.doctorServicePriceRuleId, medicalRequestPriceRuleId);
  assert.equal(Number(preparedDraft.amountDue), 200);

  await assert.rejects(
    request(`/doctor/medical-requests/${visibleRequest.id}/release`, {
      method: "PATCH",
      headers: doctorHeaders,
    }),
    /409: The medical request payment must be verified before release/,
  );
  await assert.rejects(
    request(`/doctor/medical-requests/${visibleRequest.id}/release`, {
      method: "PATCH",
      headers: secretaryHeaders,
    }),
    /403: You do not have permission to access this page/,
  );
  await assert.rejects(
    downloadPatientDocument(visibleRequest.id, patientHeaders),
    /404: Medical request document is not available/,
  );

  const removedDocument = await request(
    `/doctor/medical-requests/${visibleRequest.id}/document`,
    {
      method: "DELETE",
      headers: doctorHeaders,
    },
  );
  assert.equal(removedDocument.request.status, "IN_REVIEW");
  assert.equal(removedDocument.request.document, null);

  const replacementReady = await uploadMedicalDocument(
    visibleRequest.id,
    doctorHeaders,
    "updated-medical-certificate.pdf",
    {
      issueDate: certificateIssueDate,
      validUntil: certificateValidUntilDate,
    },
  );
  assert.equal(replacementReady.request.status, "READY_FOR_RELEASE");
  assert.equal(
    replacementReady.request.document.fileName,
    "updated-medical-certificate.pdf",
  );
  assert.equal(
    replacementReady.request.document.issuedDate,
    certificateIssueDate,
  );
  assert.equal(
    replacementReady.request.document.validUntil,
    certificateValidUntilDate,
  );

  const medicalRequestPayment = replacementReady.request.payment;
  assert.equal(medicalRequestPayment.isPosted, false);
  await assert.rejects(
    request(`/patient/payments/${medicalRequestPayment.id}/pay`, {
      method: "PATCH",
      headers: patientHeaders,
      body: JSON.stringify({
        amountPaid: 200,
        method: "E_WALLET",
        paymentProvider: "GCash",
        externalReference: `MED-REQ-DRAFT-${stamp}`,
      }),
    }),
    /404: Payment record not found\./,
  );

  const secretaryMedicalRequestPayments = await request(
    "/doctor/payments?status=UNPAID&type=MEDICAL_REQUEST",
    { headers: secretaryHeaders },
  );
  assert.equal(
    secretaryMedicalRequestPayments.payments.some(
      (paymentRecord) =>
        paymentRecord.id === medicalRequestPayment.id &&
        paymentRecord.isPosted === false,
    ),
    true,
  );

  const postedMedicalRequestPayment = await request(
    `/doctor/medical-requests/${visibleRequest.id}/payment`,
    {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify({
        servicePriceRuleId: medicalRequestPriceRuleId,
        subtotal: 125,
        totalDiscount: 0,
        amountPaid: 0,
        method: "CASH",
        paymentProvider: "",
        externalReference: "",
      }),
    },
  );
  assert.equal(postedMedicalRequestPayment.payment.status, "UNPAID");
  assert.equal(postedMedicalRequestPayment.payment.isPosted, true);

  const submittedMedicalRequestPayment = await request(
    `/doctor/medical-requests/${visibleRequest.id}/payment`,
    {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify({
        servicePriceRuleId: medicalRequestPriceRuleId,
        subtotal: 125,
        totalDiscount: 0,
        amountPaid: postedMedicalRequestPayment.payment.amountDue,
        method: "CASH",
        paymentProvider: "",
        externalReference: "",
      }),
    },
  );
  assert.equal(
    submittedMedicalRequestPayment.payment.status,
    "VERIFIED",
  );
  assert.ok(submittedMedicalRequestPayment.payment.verifiedAt);

  const staffPaymentList = await request(
    "/staff/payments?status=PENDING_VERIFICATION",
    { headers: staffHeaders },
  );
  assert.equal(
    staffPaymentList.payments.some(
      (paymentRecord) =>
        paymentRecord.id === postedMedicalRequestPayment.payment.id,
    ),
    false,
  );

  await assert.rejects(
    request(`/staff/payments/${postedMedicalRequestPayment.payment.id}/verify`, {
      method: "PATCH",
      headers: staffHeaders,
      body: JSON.stringify({ status: "VERIFIED", rejectionReason: "" }),
    }),
    /404: Route not found: PATCH \/api\/staff\/payments\//,
  );

  await assert.rejects(
    request(
      `/doctor/payments/${postedMedicalRequestPayment.payment.id}/verify`,
      {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "VERIFIED", rejectionReason: "" }),
      },
    ),
    /409: Only payments pending verification can be reviewed\./,
  );

  const released = await request(`/doctor/medical-requests/${visibleRequest.id}/release`, {
    method: "PATCH",
    headers: doctorHeaders,
  });
  assert.equal(released.request.status, "RELEASED");
  assert.equal(Boolean(released.request.releasedAt), true);
  assert.equal(released.request.mailboxReadAt, null);
  assert.equal(released.request.document.issuedDate, certificateIssueDate);
  assert.equal(
    released.request.document.validUntil,
    certificateValidUntilDate,
  );
  assert.equal(released.request.releasedByDoctor.name, "Assigned Doctor");

  await assert.rejects(
    request(`/doctor/medical-requests/${rejectableRequest.id}`, {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({ status: "REJECTED", rejectionReason: "" }),
    }),
    /400: Please check the submitted information/,
  );

  const rejected = await request(
    `/doctor/medical-requests/${rejectableRequest.id}`,
    {
      method: "PATCH",
      headers: secretaryHeaders,
      body: JSON.stringify({
        status: "REJECTED",
        rejectionReason: "The selected document type is not available.",
      }),
    },
  );
  assert.equal(rejected.request.status, "REJECTED");
  assert.equal(
    rejected.request.rejectionReason,
    "The selected document type is not available.",
  );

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
  assert.equal(patientReleasedRequest.mailboxReadAt, null);
  assert.equal(
    patientReleasedRequest.document.issuedDate,
    certificateIssueDate,
  );
  assert.equal(
    patientReleasedRequest.document.validUntil,
    certificateValidUntilDate,
  );

  const readRequest = await request(
    `/patient/medical-requests/${visibleRequest.id}/read`,
    {
      method: "PATCH",
      headers: patientHeaders,
    },
  );
  assert.equal(Boolean(readRequest.request.mailboxReadAt), true);

  const patientRequestsAfterRead = await request("/patient/medical-requests", {
    headers: patientHeaders,
  });
  const persistedReadRequest = patientRequestsAfterRead.requests.find(
    (requestRecord) => requestRecord.id === visibleRequest.id,
  );
  assert.equal(
    persistedReadRequest.mailboxReadAt,
    readRequest.request.mailboxReadAt,
  );

  const repeatedReadRequest = await request(
    `/patient/medical-requests/${visibleRequest.id}/read`,
    {
      method: "PATCH",
      headers: patientHeaders,
    },
  );
  assert.equal(
    repeatedReadRequest.request.mailboxReadAt,
    readRequest.request.mailboxReadAt,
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
    "Secretary medical request review, doctor document preparation and release, payment verification, and patient download are correct.",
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
    await prisma.doctorServicePriceRule.deleteMany({ where: { id: priceRuleId } });
  }
  if (createdMedicalRequestPriceRule && medicalRequestPriceRuleId) {
    await prisma.servicePriceRule.deleteMany({
      where: { code: "REQUEST_MEDICAL_CERTIFICATE" },
    });
  }
  if (doctorUserId) {
    await prisma.doctorServicePriceRule.deleteMany({
      where: { doctor: { userId: doctorUserId } },
    });
  }

  const auditUserIds = [secretaryUserId, staffUserId].filter(Boolean);
  if (auditUserIds.length > 0) {
    await prisma.auditTrail.deleteMany({
      where: {
        actorUserId: {
          in: auditUserIds,
        },
      },
    });
  }

  for (const userId of [
    secretaryUserId,
    otherSecretaryUserId,
    staffUserId,
    patientUserId,
    doctorUserId,
    otherDoctorUserId,
  ].filter(Boolean)) {
    await prisma.user.deleteMany({ where: { id: userId } });
  }

  await prisma.$disconnect();
}
