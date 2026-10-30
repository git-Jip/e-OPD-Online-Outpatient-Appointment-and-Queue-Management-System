import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";
import { backfillMissingDoctorPrices, copySharedPricesToDoctor } from "../../src/services/doctorPriceRuleService.js";
import { ensureConsultationCharge } from "../../src/services/consultationBillingService.js";
import { createPatientMedicalRequest } from "../../src/services/medicalRequestService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

const stamp = Date.now().toString().slice(-7);
const password = "DoctorPrices123!";
const emails = ["patient", "admin", "doctor-a", "doctor-b", "secretary-a", "secretary-b"]
  .map((label) => `doctor-prices-${label}-${stamp}@eopd.test`);
const users = [];
const rules = [];
let fallbackCertificateAmount;
let server;
let baseUrl;

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  return { status: response.status, body: await response.json() };
}

try {
  await ensureSystemRoles();
  const roles = Object.fromEntries((await prisma.role.findMany()).map((role) => [role.code, role.id]));
  const passwordHash = await hash(password, 4);
  const common = (email, roleCode) => ({
    email, passwordHash, roleId: roles[roleCode],
    termsAcceptedAt: new Date(), termsVersion: "1.0",
  });
  const patient = await prisma.user.create({
    data: {
      ...common(emails[0], "PATIENT"),
      patient: { create: {
        firstName: "Price", lastName: "Patient", contactNumber: `0911${stamp}`,
        addressLine: "Local test", dateOfBirth: new Date("1990-01-01"),
      } },
    }, include: { patient: true },
  });
  users.push(patient.id);
  const admin = await prisma.user.create({
    data: {
      ...common(emails[1], "ADMIN"),
      administrator: { create: {
        firstName: "Price", lastName: "Admin", employeeNumber: `PRICE-ADMIN-${stamp}`,
        contactNumber: `0912${stamp}`, position: "Administrator",
      } },
    },
  });
  users.push(admin.id);
  const doctors = [];
  for (const [index, email] of emails.slice(2, 4).entries()) {
    const doctor = await prisma.user.create({
      data: {
        ...common(email, "DOCTOR"),
        doctor: { create: {
          firstName: "Price", lastName: `Doctor ${["Alpha", "Beta"][index]}`,
          contactNumber: `0913${index}${stamp.slice(0, 6)}`,
          licenseNumber: `PRICE-DOC-${index}-${stamp}`, specialization: "PEDIATRICIAN",
        } },
      }, include: { doctor: true },
    });
    users.push(doctor.id);
    doctors.push(doctor.doctor);
  }
  const secretaries = [];
  for (const [index, email] of emails.slice(4).entries()) {
    const secretary = await prisma.user.create({
      data: {
        ...common(email, "DOCTOR_SECRETARY"),
        doctorSecretary: { create: {
          assignedDoctorId: doctors[index].id,
          firstName: "Price", lastName: `Secretary ${["Alpha", "Beta"][index]}`,
          employeeNumber: `PRICE-SEC-${index}-${stamp}`,
          contactNumber: `0914${index}${stamp.slice(0, 6)}`,
        } },
      },
    });
    users.push(secretary.id);
    secretaries.push(secretary);
  }

  for (const [code, amount] of [["OPD_CONSULTATION", 500], ["REQUEST_MEDICAL_CERTIFICATE", 125]]) {
    const shared = await prisma.servicePriceRule.upsert({
      where: { code }, update: {},
      create: { code, name: code, amount, createdById: admin.id, updatedById: admin.id },
    });
    if (shared.createdById === admin.id) rules.push(shared.id);
    if (code === "REQUEST_MEDICAL_CERTIFICATE") fallbackCertificateAmount = Number(shared.amount);
  }
  const rollBackCatchUp = new Error("Roll back startup backfill test");
  await assert.rejects(prisma.$transaction(async (transaction) => {
    await backfillMissingDoctorPrices(transaction);
    await backfillMissingDoctorPrices(transaction);
    for (const doctor of doctors) {
      assert.equal(await transaction.doctorServicePriceRule.count({
        where: { doctorId: doctor.id, code: "OPD_CONSULTATION" },
      }), 1);
    }
    throw rollBackCatchUp;
  }), (error) => error === rollBackCatchUp);
  for (const doctor of doctors) {
    await prisma.$transaction((transaction) => copySharedPricesToDoctor(transaction, doctor.id));
    await prisma.$transaction((transaction) => copySharedPricesToDoctor(transaction, doctor.id));
    assert.equal(await prisma.doctorServicePriceRule.count({ where: { doctorId: doctor.id, code: "OPD_CONSULTATION" } }), 1);
  }

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const login = async (email) => {
    const response = await request("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
    assert.equal(response.status, 200);
    return { Authorization: `Bearer ${response.body.accessToken}` };
  };
  const adminHeaders = await login(emails[1]);
  const patientHeaders = await login(emails[0]);
  const doctorAHeaders = await login(emails[2]);
  const secretaryAHeaders = await login(emails[4]);
  const secretaryBHeaders = await login(emails[5]);

  const newDoctor = await request("/admin/users", {
    method: "POST", headers: adminHeaders,
    body: JSON.stringify({
      role: "DOCTOR", email: `doctor-prices-new-${stamp}@eopd.test`, password,
      firstName: "New", lastName: "Doctor", contactNumber: `0915${stamp}`,
      licenseNumber: `PRICE-NEW-${stamp}`, specialization: "PEDIATRICIAN",
    }),
  });
  assert.equal(newDoctor.status, 201, JSON.stringify(newDoctor.body));
  users.push(newDoctor.body.user.id);
  assert.equal(await prisma.doctorServicePriceRule.count({
    where: { doctorId: newDoctor.body.user.doctorProfileId, code: "OPD_CONSULTATION" },
  }), 1);
  const promoted = await prisma.user.create({
    data: {
      ...common(`doctor-prices-promote-${stamp}@eopd.test`, "PATIENT"),
      patient: { create: {
        firstName: "Promote", lastName: "Patient", contactNumber: `0916${stamp}`,
        addressLine: "Local test", dateOfBirth: new Date("1991-01-01"),
      } },
    },
  });
  users.push(promoted.id);
  const assigned = await request(`/admin/users/${promoted.id}/role`, {
    method: "PATCH", headers: adminHeaders,
    body: JSON.stringify({
      role: "DOCTOR", firstName: "Promoted", lastName: "Doctor",
      contactNumber: `0917${stamp}`, licenseNumber: `PRICE-PROMOTE-${stamp}`,
      specialization: "PEDIATRICIAN",
    }),
  });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
  assert.equal(await prisma.doctorServicePriceRule.count({
    where: { doctorId: assigned.body.user.doctorProfileId, code: "OPD_CONSULTATION" },
  }), 1);

  assert.equal((await request("/admin/price-rules", { headers: adminHeaders })).status, 404);
  assert.equal((await request("/doctor/managed-price-rules", { headers: adminHeaders })).status, 403);
  const managedA = await request("/doctor/managed-price-rules", { headers: secretaryAHeaders });
  assert.equal(managedA.status, 200);
  assert.equal(managedA.body.doctorId, doctors[0].id);
  const managedB = await request("/doctor/managed-price-rules", { headers: secretaryBHeaders });
  assert.equal(managedB.status, 200);
  const custom = await request("/doctor/managed-price-rules", {
    method: "POST", headers: secretaryAHeaders,
    body: JSON.stringify({ code: `CUSTOM_${stamp}`, name: "Custom service", amount: 90, isActive: true }),
  });
  assert.equal(custom.status, 201);
  assert.equal((await request("/doctor/managed-price-rules", { headers: secretaryBHeaders }))
    .body.priceRules.some((rule) => rule.id === custom.body.priceRule.id), false);
  assert.equal((await request(`/doctor/managed-price-rules/${custom.body.priceRule.id}`, {
    method: "DELETE", headers: adminHeaders,
  })).status, 403);
  assert.equal((await request(`/doctor/managed-price-rules/${custom.body.priceRule.id}`, {
    method: "DELETE", headers: secretaryBHeaders,
  })).status, 404);
  assert.equal((await request(`/doctor/managed-price-rules/${custom.body.priceRule.id}`, {
    method: "DELETE", headers: secretaryAHeaders,
  })).status, 200);
  assert.equal((await request(`/doctor/managed-price-rules/${custom.body.priceRule.id}`, {
    method: "PUT", headers: secretaryAHeaders,
    body: JSON.stringify({ amount: 120 }),
  })).status, 404);
  assert.equal((await request(`/doctor/managed-price-rules/${custom.body.priceRule.id}`, {
    method: "DELETE", headers: secretaryAHeaders,
  })).status, 404);
  assert.equal((await request("/doctor/managed-price-rules", { headers: secretaryAHeaders }))
    .body.priceRules.some((rule) => rule.id === custom.body.priceRule.id), false);
  assert.equal((await request("/doctor/price-rules", { headers: secretaryAHeaders }))
    .body.priceRules.some((rule) => rule.id === custom.body.priceRule.id), false);
  const addedAgain = await request("/doctor/managed-price-rules", {
    method: "POST", headers: secretaryAHeaders,
    body: JSON.stringify({ code: `CUSTOM_${stamp}`, name: "Custom service again", amount: 95, isActive: true }),
  });
  assert.equal(addedAgain.status, 201);
  assert.equal(addedAgain.body.priceRule.id, custom.body.priceRule.id);
  assert.equal(addedAgain.body.priceRule.amount, 95);
  const consultationA = managedA.body.priceRules.find((rule) => rule.code === "OPD_CONSULTATION");
  const consultationB = managedB.body.priceRules.find((rule) => rule.code === "OPD_CONSULTATION");
  const certificateA = managedA.body.priceRules.find((rule) => rule.code === "REQUEST_MEDICAL_CERTIFICATE");
  assert.notEqual(consultationA.id, consultationB.id);
  assert.equal((await request(`/doctor/managed-price-rules/${consultationB.id}`, {
    method: "PUT", headers: secretaryAHeaders,
    body: JSON.stringify({ amount: 999 }),
  })).status, 404);
  const renamedConsultation = await request(`/doctor/managed-price-rules/${consultationA.id}`, {
    method: "PUT", headers: secretaryAHeaders,
    body: JSON.stringify({
      code: "OPD_CONSULTATION", category: "APPOINTMENT",
      name: "By appointment consultation", amount: 650,
    }),
  });
  assert.equal(renamedConsultation.status, 200);
  assert.equal(renamedConsultation.body.priceRule.code, "OPD_CONSULTATION");
  assert.equal(renamedConsultation.body.priceRule.category, "APPOINTMENT");
  assert.equal(renamedConsultation.body.priceRule.name, "By appointment consultation");
  assert.equal((await request("/doctor/managed-price-rules", {
    method: "POST", headers: secretaryAHeaders,
    body: JSON.stringify({
      code: "OPD_BY_APPOINTMENT_CONSULTATION", category: "APPOINTMENT",
      name: "By appointment consultation", amount: 650, isActive: true,
    }),
  })).status, 400);
  assert.equal((await request("/doctor/managed-price-rules", {
    method: "POST", headers: secretaryAHeaders,
    body: JSON.stringify({
      code: "OPD_CONSULTATION", category: "APPOINTMENT",
      name: "Duplicate appointment consultation", amount: 999, isActive: true,
    }),
  })).status, 409);
  assert.equal((await request(`/doctor/managed-price-rules/${certificateA.id}`, {
    method: "PUT", headers: secretaryAHeaders,
    body: JSON.stringify({ amount: 180 }),
  })).status, 200);
  assert.equal((await request(`/doctor/managed-price-rules/${consultationB.id}`, {
    method: "PUT", headers: secretaryBHeaders,
    body: JSON.stringify({ amount: 750 }),
  })).status, 200);
  const doctorList = await request("/doctors", { headers: patientHeaders });
  assert.equal(doctorList.body.doctors.find((doctor) => doctor.id === doctors[0].id).consultationPriceRule.amount, 650);
  assert.equal(doctorList.body.doctors.find((doctor) => doctor.id === doctors[1].id).consultationPriceRule.amount, 750);

  const appointment = await prisma.appointment.create({
    data: {
      patientId: patient.patient.id, doctorId: doctors[0].id,
      appointmentDate: new Date("2026-10-19T00:00:00.000Z"),
      startTime: "09:00", endTime: "09:30", bookingPath: "APPOINTMENT",
      source: "ONLINE", status: "COMPLETED", bookedById: patient.id,
      completedAt: new Date(),
    },
  });
  assert.equal((await request(`/doctor/appointments/${appointment.id}/payment`, {
    method: "POST", headers: secretaryAHeaders,
    body: JSON.stringify({
      servicePriceRuleId: consultationB.id, subtotal: 750,
      totalDiscount: 0, amountPaid: 0, method: "CASH", lineItems: [],
    }),
  })).status, 400);
  await prisma.$transaction((transaction) => ensureConsultationCharge(transaction, patient.id, appointment.id));
  const billed = await prisma.paymentRecord.findUniqueOrThrow({ where: { appointmentId: appointment.id } });
  assert.equal(Number(billed.amountDue), 650);
  assert.equal(billed.doctorServicePriceRuleId, consultationA.id);
  assert.equal((await prisma.paymentLineItem.findFirstOrThrow({
    where: { paymentId: billed.id, sortOrder: 0 },
  })).label, "By appointment consultation");
  assert.equal((await request(`/doctor/managed-price-rules/${consultationA.id}`, {
    method: "PUT", headers: secretaryAHeaders,
    body: JSON.stringify({ amount: 700 }),
  })).status, 200);
  assert.equal(Number((await prisma.paymentRecord.findUniqueOrThrow({ where: { id: billed.id } })).amountDue), 650);
  assert.equal((await request(`/doctor/appointments/${appointment.id}/payment`, {
    method: "POST", headers: secretaryAHeaders,
    body: JSON.stringify({
      servicePriceRuleId: consultationA.id, subtotal: 650,
      totalDiscount: 0, amountPaid: 0, method: "CASH", lineItems: [],
    }),
  })).status, 201);
  assert.equal(Number((await prisma.paymentRecord.findUniqueOrThrow({ where: { id: billed.id } })).amountDue), 650);

  const legacySharedRule = await prisma.servicePriceRule.findUniqueOrThrow({
    where: { code: "OPD_CONSULTATION" },
  });
  const legacyAppointment = await prisma.appointment.create({
    data: {
      patientId: patient.patient.id, doctorId: doctors[0].id,
      appointmentDate: new Date("2026-10-18T00:00:00.000Z"),
      startTime: "10:00", endTime: "10:30", bookingPath: "APPOINTMENT",
      source: "ONLINE", status: "COMPLETED", bookedById: patient.id,
      completedAt: new Date(),
    },
  });
  const legacyBill = await prisma.paymentRecord.create({
    data: {
      appointmentId: legacyAppointment.id, servicePriceRuleId: legacySharedRule.id,
      subtotal: 460, totalDiscount: 0, amountDue: 460, amountPaid: 0,
      method: "CASH", status: "UNPAID", isPosted: false,
      lineItems: { create: { label: "Legacy consultation", amount: 460, sortOrder: 0 } },
    },
  });
  assert.equal((await request(`/doctor/appointments/${legacyAppointment.id}/payment`, {
    method: "POST", headers: secretaryAHeaders,
    body: JSON.stringify({
      servicePriceRuleId: legacySharedRule.id, subtotal: 460,
      totalDiscount: 0, amountPaid: 0, method: "CASH", lineItems: [],
    }),
  })).status, 201);
  assert.equal(Number((await prisma.paymentRecord.findUniqueOrThrow({ where: { id: legacyBill.id } })).amountDue), 460);

  const doctorless = await request("/patient/medical-request-price-rules", { headers: patientHeaders });
  const linked = await request(`/patient/medical-request-price-rules?appointmentId=${appointment.id}`, { headers: patientHeaders });
  const priceFor = (response) => response.body.priceRules.find((entry) => entry.requestType === "MEDICAL_CERTIFICATE").priceRule.amount;
  assert.equal(priceFor(doctorless), fallbackCertificateAmount);
  assert.equal(priceFor(linked), 180);
  assert.equal(linked.body.priceRules.some((entry) => entry.requestType === "PRESCRIPTION_COPY"), false);
  const customDocument = await request("/doctor/managed-price-rules", {
    method: "POST", headers: secretaryAHeaders,
    body: JSON.stringify({
      code: `REQUEST_REFERRAL_${stamp}`, category: "MEDICAL_REQUEST",
      name: "Referral letter", amount: 145, isActive: true,
    }),
  });
  assert.equal(customDocument.status, 201);
  const customRuleId = customDocument.body.priceRule.id;
  assert.equal((await request(`/doctor/managed-price-rules/${customRuleId}`, {
    method: "PUT", headers: secretaryAHeaders,
    body: JSON.stringify({ code: "OPD_CONSULTATION" }),
  })).status, 400);
  const customInPatientList = await request(`/patient/medical-request-price-rules?appointmentId=${appointment.id}`, {
    headers: patientHeaders,
  });
  assert.equal(customInPatientList.body.priceRules.some((entry) =>
    entry.requestType === "OTHER" && entry.priceRule.id === customRuleId && entry.priceRule.name === "Referral letter"), true);
  const customRequest = await request("/patient/medical-requests", {
    method: "POST", headers: patientHeaders,
    body: JSON.stringify({
      appointmentId: appointment.id, priceRuleId: customRuleId,
      requestType: "OTHER", purpose: "Referral for specialist review",
    }),
  });
  assert.equal(customRequest.status, 201);
  assert.equal(customRequest.body.request.priceRule.name, "Referral letter");
  assert.equal(customRequest.body.request.priceRule.amount, 145);
  const customBill = await prisma.paymentRecord.findUniqueOrThrow({
    where: { medicalRequestId: customRequest.body.request.id },
    include: { lineItems: true },
  });
  assert.equal(customBill.doctorServicePriceRuleId, customRuleId);
  assert.equal(Number(customBill.amountDue), 145);
  assert.equal(customBill.lineItems[0].label, "Referral letter");
  const otherDoctorDocument = await request("/doctor/managed-price-rules", {
    method: "POST", headers: secretaryBHeaders,
    body: JSON.stringify({
      code: `REQUEST_REFERRAL_${stamp}`, category: "MEDICAL_REQUEST",
      name: "Other doctor's referral", amount: 230, isActive: true,
    }),
  });
  assert.equal(otherDoctorDocument.status, 201);
  assert.equal((await request("/patient/medical-requests", {
    method: "POST", headers: patientHeaders,
    body: JSON.stringify({
      appointmentId: appointment.id, priceRuleId: otherDoctorDocument.body.priceRule.id,
      requestType: "OTHER", purpose: "Wrong doctor's service",
    }),
  })).status, 409);
  assert.equal((await request("/patient/medical-requests", {
    method: "POST", headers: patientHeaders,
    body: JSON.stringify({
      appointmentId: appointment.id, priceRuleId: customRuleId,
      requestType: "MEDICAL_CERTIFICATE", purpose: "Incorrect service selection",
    }),
  })).status, 409);
  assert.equal((await request(`/doctor/managed-price-rules/${customRuleId}`, {
    method: "DELETE", headers: secretaryAHeaders,
  })).status, 200);
  assert.equal((await request(`/patient/medical-request-price-rules?appointmentId=${appointment.id}`, {
    headers: patientHeaders,
  })).body.priceRules.some((entry) => entry.priceRule.id === customRuleId), false);
  assert.equal((await request("/patient/medical-requests", {
    method: "POST", headers: patientHeaders,
    body: JSON.stringify({
      appointmentId: appointment.id, priceRuleId: customRuleId,
      requestType: "OTHER", purpose: "Removed service selection",
    }),
  })).status, 409);
  assert.equal(Number((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: customBill.id },
  })).amountDue), 145);
  assert.equal((await request("/doctor/managed-price-rules/templates/REQUEST_PRESCRIPTION_COPY", {
    method: "DELETE", headers: adminHeaders,
  })).status, 403);
  assert.equal((await request("/doctor/managed-price-rules/templates/REQUEST_PRESCRIPTION_COPY", {
    method: "DELETE", headers: secretaryAHeaders,
  })).status, 200);
  const removedWithoutPrice = await request("/doctor/managed-price-rules", { headers: secretaryAHeaders });
  const prescriptionPlaceholder = removedWithoutPrice.body.removedRules.find((rule) => rule.code === "REQUEST_PRESCRIPTION_COPY");
  assert.equal(prescriptionPlaceholder.amount, 0);
  assert.equal(removedWithoutPrice.body.priceRules.some((rule) => rule.code === "REQUEST_PRESCRIPTION_COPY"), false);
  await backfillMissingDoctorPrices();
  assert.equal((await request("/doctor/managed-price-rules", { headers: secretaryAHeaders }))
    .body.removedRules.some((rule) => rule.code === "REQUEST_PRESCRIPTION_COPY"), true);
  const prescription = await request("/doctor/managed-price-rules", {
    method: "POST", headers: secretaryAHeaders,
    body: JSON.stringify({ code: "REQUEST_PRESCRIPTION_COPY", name: "Prescription copy", amount: 80, isActive: true }),
  });
  assert.equal(prescription.status, 201);
  assert.equal(prescription.body.priceRule.id, prescriptionPlaceholder.id);
  assert.equal((await request(`/patient/medical-request-price-rules?appointmentId=${appointment.id}`, { headers: patientHeaders }))
    .body.priceRules.some((entry) => entry.requestType === "PRESCRIPTION_COPY"), true);
  assert.equal((await request(`/doctor/managed-price-rules/${prescription.body.priceRule.id}`, {
    method: "DELETE", headers: secretaryAHeaders,
  })).status, 200);
  assert.equal((await request(`/patient/medical-request-price-rules?appointmentId=${appointment.id}`, { headers: patientHeaders }))
    .body.priceRules.some((entry) => entry.requestType === "PRESCRIPTION_COPY"), false);
  assert.equal((await request("/patient/medical-requests", {
    method: "POST", headers: patientHeaders,
    body: JSON.stringify({ appointmentId: appointment.id, requestType: "PRESCRIPTION_COPY", purpose: "Local prescription test" }),
  })).status, 409);
  const prescriptionAddedAgain = await request("/doctor/managed-price-rules", {
    method: "POST", headers: secretaryAHeaders,
    body: JSON.stringify({ code: "REQUEST_PRESCRIPTION_COPY", name: "Prescription copy", amount: 95, isActive: true }),
  });
  assert.equal(prescriptionAddedAgain.status, 201);
  assert.equal(prescriptionAddedAgain.body.priceRule.id, prescription.body.priceRule.id);
  assert.equal((await request(`/patient/medical-request-price-rules?appointmentId=${appointment.id}`, { headers: patientHeaders }))
    .body.priceRules.some((entry) => entry.requestType === "PRESCRIPTION_COPY" && entry.priceRule.amount === 95), true);
  const linkedRequest = await createPatientMedicalRequest(patient.id, {
    appointmentId: appointment.id, requestType: "MEDICAL_CERTIFICATE", purpose: "Local test",
  });
  await assert.rejects(createPatientMedicalRequest(patient.id, {
    requestType: "MEDICAL_CERTIFICATE", purpose: "Local fallback test",
  }), /Choose a completed visit/);
  // Existing doctorless requests retain their legacy billing snapshot.
  const fallbackRule = await prisma.servicePriceRule.findUniqueOrThrow({ where: { code: "REQUEST_MEDICAL_CERTIFICATE" } });
  const doctorlessRequest = await prisma.medicalRequest.create({ data: {
    patientId: patient.patient.id, requestType: "MEDICAL_CERTIFICATE", purpose: "Legacy fallback request",
    paymentRecord: { create: {
      servicePriceRuleId: fallbackRule.id, subtotal: fallbackCertificateAmount, totalDiscount: 0,
      amountDue: fallbackCertificateAmount, amountPaid: 0, method: "CASH", status: "UNPAID", isPosted: false,
    } },
  } });
  const linkedBill = await prisma.paymentRecord.findUniqueOrThrow({ where: { medicalRequestId: linkedRequest.id } });
  const fallbackBill = await prisma.paymentRecord.findUniqueOrThrow({ where: { medicalRequestId: doctorlessRequest.id } });
  assert.equal(Number(linkedBill.amountDue), 180);
  assert.equal(linkedBill.doctorServicePriceRuleId, certificateA.id);
  assert.equal(Number(fallbackBill.amountDue), fallbackCertificateAmount);
  assert.equal(fallbackBill.servicePriceRuleId !== null, true);
  assert.equal((await request(`/doctor/managed-price-rules/${certificateA.id}`, {
    method: "PUT", headers: secretaryAHeaders, body: JSON.stringify({ amount: 220 }),
  })).status, 200);
  assert.equal(Number((await prisma.paymentRecord.findUniqueOrThrow({ where: { id: linkedBill.id } })).amountDue), 180);
  assert.equal((await request(`/doctor/managed-price-rules/${certificateA.id}`, {
    method: "PUT", headers: secretaryAHeaders, body: JSON.stringify({ isActive: false }),
  })).status, 200);
  await prisma.medicalRequest.update({ where: { id: linkedRequest.id }, data: { status: "IN_REVIEW" } });
  const document = new FormData();
  document.append("document", new Blob(["Prepared certificate"], { type: "application/pdf" }), "certificate.pdf");
  const prepared = await fetch(`${baseUrl}/doctor/medical-requests/${linkedRequest.id}/document`, {
    method: "POST", headers: doctorAHeaders, body: document,
  });
  assert.equal(prepared.status, 201);
  assert.equal((await prepared.json()).request.status, "READY_FOR_RELEASE");
  assert.equal(Number((await prisma.paymentRecord.findUniqueOrThrow({ where: { id: linkedBill.id } })).amountDue), 180);
  assert.equal((await request(`/doctor/medical-requests/${linkedRequest.id}/payment`, {
    method: "POST", headers: secretaryAHeaders,
    body: JSON.stringify({
      servicePriceRuleId: certificateA.id, subtotal: 180,
      totalDiscount: 0, amountPaid: 0, method: "CASH", lineItems: [],
    }),
  })).status, 201);
  assert.equal(Number((await prisma.paymentRecord.findUniqueOrThrow({ where: { id: linkedBill.id } })).amountDue), 180);
  assert.equal((await request("/doctor/price-rules", { headers: secretaryAHeaders })).body.priceRules.some((rule) => rule.id === consultationB.id), false);
  assert.equal((await request(`/doctor/managed-price-rules/${certificateA.id}`, {
    method: "DELETE", headers: secretaryAHeaders,
  })).status, 200);
  assert.equal((await request("/doctor/managed-price-rules", { headers: secretaryAHeaders }))
    .body.priceRules.some((rule) => rule.id === certificateA.id), false);
  const savedAfterRemoval = await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: linkedBill.id }, include: { lineItems: true },
  });
  assert.equal(Number(savedAfterRemoval.amountDue), 180);
  assert.equal(savedAfterRemoval.doctorServicePriceRuleId, certificateA.id);
  assert.equal(Number(savedAfterRemoval.lineItems.find((item) => item.sortOrder === 0).amount), 180);
  const certificateAddedAgain = await request("/doctor/managed-price-rules", {
    method: "POST", headers: secretaryAHeaders,
    body: JSON.stringify({ code: "REQUEST_MEDICAL_CERTIFICATE", name: "Medical certificate", amount: 230, isActive: true }),
  });
  assert.equal(certificateAddedAgain.status, 201);
  assert.equal(certificateAddedAgain.body.priceRule.id, certificateA.id);
  assert.equal(priceFor(await request(`/patient/medical-request-price-rules?appointmentId=${appointment.id}`, { headers: patientHeaders })), 230);
  assert.equal(Number((await prisma.paymentRecord.findUniqueOrThrow({ where: { id: linkedBill.id } })).amountDue), 180);
  const audit = await prisma.auditTrail.findMany({ where: { actorUserId: { in: secretaries.map((secretary) => secretary.id) }, action: "DOCTOR_PRICE_RULE_UPDATED" } });
  assert.equal(audit.length >= 5, true);
  assert.equal(await prisma.auditTrail.count({ where: { actorUserId: secretaries[0].id, action: "DOCTOR_PRICE_RULE_CREATED", entityId: custom.body.priceRule.id } }), 1);
  assert.equal(await prisma.auditTrail.count({ where: { actorUserId: secretaries[0].id, action: "DOCTOR_PRICE_RULE_REMOVED", entityId: custom.body.priceRule.id } }), 1);
  assert.equal((await request(`/doctor/managed-price-rules/${consultationA.id}`, {
    method: "DELETE", headers: secretaryAHeaders,
  })).status, 200);
  await backfillMissingDoctorPrices();
  assert.equal((await request("/doctor/managed-price-rules", { headers: secretaryAHeaders }))
    .body.priceRules.some((rule) => rule.id === consultationA.id), false);
  assert.equal((await request("/doctors", { headers: patientHeaders }))
    .body.doctors.find((doctor) => doctor.id === doctors[0].id).consultationPriceRule, null);
  const afterRemovalAppointment = await prisma.appointment.create({
    data: {
      patientId: patient.patient.id, doctorId: doctors[0].id,
      appointmentDate: new Date("2026-10-19T00:00:00.000Z"),
      startTime: "11:00", endTime: "11:30", bookingPath: "APPOINTMENT",
      source: "ONLINE", status: "COMPLETED", bookedById: patient.id,
      completedAt: new Date(),
    },
  });
  assert.equal(await prisma.$transaction((transaction) =>
    ensureConsultationCharge(transaction, patient.id, afterRemovalAppointment.id)), null);
  assert.equal(await prisma.paymentRecord.count({ where: { appointmentId: afterRemovalAppointment.id } }), 0);
  const consultationAddedAgain = await request("/doctor/managed-price-rules", {
    method: "POST", headers: secretaryAHeaders,
    body: JSON.stringify({
      code: "OPD_CONSULTATION", category: "APPOINTMENT",
      name: "Updated appointment consultation", amount: 730, isActive: true,
    }),
  });
  assert.equal(consultationAddedAgain.status, 201);
  assert.equal(consultationAddedAgain.body.priceRule.id, consultationA.id);
  assert.equal(consultationAddedAgain.body.priceRule.code, "OPD_CONSULTATION");
  assert.equal(consultationAddedAgain.body.priceRule.category, "APPOINTMENT");
  await prisma.$transaction((transaction) =>
    ensureConsultationCharge(transaction, patient.id, afterRemovalAppointment.id));
  const newBill = await prisma.paymentRecord.findUniqueOrThrow({
    where: { appointmentId: afterRemovalAppointment.id },
  });
  assert.equal(Number(newBill.amountDue), 730);
  assert.equal(Number((await prisma.paymentRecord.findUniqueOrThrow({ where: { id: billed.id } })).amountDue), 650);
  assert.equal((await prisma.paymentLineItem.findFirstOrThrow({
    where: { paymentId: billed.id, sortOrder: 0 },
  })).label, "By appointment consultation");
  await prisma.doctorSecretary.update({
    where: { userId: secretaries[0].id }, data: { assignedDoctorId: doctors[1].id },
  });
  const reassigned = await request("/doctor/managed-price-rules", { headers: secretaryAHeaders });
  assert.equal(reassigned.body.doctorId, doctors[1].id);
  assert.equal((await request(`/doctor/managed-price-rules/${consultationA.id}`, {
    method: "PUT", headers: secretaryAHeaders, body: JSON.stringify({ amount: 800 }),
  })).status, 404);
  console.log("Doctor-scoped prices, access, billing snapshots, and fallback are correct.");
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  await prisma.auditTrail.deleteMany({ where: { actorUserId: { in: users } } });
  await prisma.notification.deleteMany({ where: { userId: { in: users } } });
  const documents = await prisma.medicalRequest.findMany({
    where: { patient: { userId: users[0] } }, select: { documentStoragePath: true },
  });
  for (const document of documents) {
    if (document.documentStoragePath) await fs.unlink(document.documentStoragePath).catch(() => {});
  }
  await prisma.paymentRecord.deleteMany({ where: { medicalRequest: { patient: { userId: users[0] } } } });
  await prisma.medicalRequest.deleteMany({ where: { patient: { userId: users[0] } } });
  await prisma.paymentRecord.deleteMany({ where: { appointment: { patient: { userId: users[0] } } } });
  await prisma.appointment.deleteMany({ where: { patient: { userId: users[0] } } });
  await prisma.doctorServicePriceRule.deleteMany({ where: { doctor: { userId: { in: users } } } });
  if (rules.length > 0) await prisma.servicePriceRule.deleteMany({ where: { id: { in: rules } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
}
