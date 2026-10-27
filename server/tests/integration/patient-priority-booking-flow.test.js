import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { mock } from "node:test";
import jwt from "jsonwebtoken";
import express from "express";
import { patientRouter } from "../../src/routes/patientRoutes.js";
import { doctorModuleRouter } from "../../src/routes/doctorModuleRoutes.js";
import { errorHandler } from "../../src/middleware/errorHandler.js";
import { prisma } from "../../src/config/prisma.js";
import { env } from "../../src/config/env.js";
import { getBusinessDateText, getBusinessTimeText } from "../../src/common/utils/date.js";
import { getSessionVersion } from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { removePriorityDocument, readPriorityDocument } from "../../src/services/priorityDocumentStorageService.js";

// This suite must never write to an ordinary development or production database.
assert.equal(env.NODE_ENV, "test");
assert.equal(env.STORAGE_DRIVER, "local", "Use local file storage for fictional test IDs.");
assert.equal(Boolean(env.PHILSMS_API_TOKEN), false, "Disable external SMS delivery for this suite.");
assert.match(new URL(env.DATABASE_URL).pathname, /^\/eopd_test_[a-f0-9]{32}$/);
assert.ok(["127.0.0.1", "localhost"].includes(new URL(env.DATABASE_URL).hostname));
const tag = crypto.randomUUID().slice(0, 8);
const today = getBusinessDateText();
// Same-day queue tests must run while the fictional clinic is open.
mock.timers.enable({ apis: ["Date"], now: new Date(`${today}T04:00:00Z`) });
const tomorrow = new Date(`${today}T00:00:00Z`);
tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
const date = tomorrow.toISOString().slice(0, 10);
const weekdays = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const users = [];
const documents = [];
const app = express();
app.use(express.json());
app.use("/api/patient", patientRouter);
app.use("/api/doctor", doctorModuleRouter);
app.use(errorHandler);
let server;
let origin;
let checks = 0;
const fileBytes = Buffer.from("%PDF-1.4\nFictional priority ID used only in an isolated test.");

async function check(name, action) { await action(); checks++; console.log(`PASS ${name}`); }
async function createUser(roleCode, nested) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const user = await prisma.user.create({ data: {
    roleId: role.id, email: `${tag}-${users.length}@example.invalid`,
    termsAcceptedAt: new Date(), termsVersion: "test", ...nested,
  }, include: { patient: true, doctor: true } });
  users.push(user.id);
  return { ...user, token: jwt.sign({ role: roleCode, sessionVersion: getSessionVersion(null) }, env.JWT_SECRET, { subject: user.id, expiresIn: "1h" }) };
}
async function call(route, { user, method = "GET", body, expected = 200 } = {}) {
  const response = await fetch(`${origin}/api${route}`, { method,
    headers: { ...(user ? { Authorization: `Bearer ${user.token}` } : {}), ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}) },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  assert.equal(response.status, expected, `${method} ${route}: ${await response.clone().text()}`);
  return response;
}
function form(details, { bytes = fileBytes, mime = "application/pdf", name = "priority-id.pdf" } = {}) {
  const body = new FormData();
  for (const [key, value] of Object.entries(details)) body.append(key, value);
  body.append("priorityId", new Blob([bytes], { type: mime }), name);
  return body;
}

try {
  await ensureSystemRoles();
  const doctor = await createUser("DOCTOR", { doctor: { create: { firstName: "Test", lastName: "Doctor", contactNumber: `${tag}-doctor`, licenseNumber: tag, specialization: "General" } } });
  const otherDoctor = await createUser("DOCTOR", { doctor: { create: { firstName: "Other", lastName: "Doctor", contactNumber: `${tag}-other`, licenseNumber: `${tag}-other`, specialization: "General" } } });
  const secretary = await createUser("DOCTOR_SECRETARY", { doctorSecretary: { create: { assignedDoctorId: doctor.doctor.id, firstName: "Test", lastName: "Secretary", contactNumber: `${tag}-secretary`, employeeNumber: tag } } });
  const outsider = await createUser("DOCTOR_SECRETARY", { doctorSecretary: { create: { assignedDoctorId: otherDoctor.doctor.id, firstName: "Other", lastName: "Secretary", contactNumber: `${tag}-outsider`, employeeNumber: `${tag}-other` } } });
  const patientData = { firstName: "Test", lastName: "Patient", dateOfBirth: new Date("1950-01-01"), addressLine: "Fictional test address", contactNumber: "09990000000", priorityCategory: "SENIOR_CITIZEN" };
  const patient = await createUser("PATIENT", { patient: { create: patientData } });
  const secondPatient = await createUser("PATIENT", { patient: { create: { ...patientData, firstName: "Second", contactNumber: "09990000001" } } });
  const thirdPatient = await createUser("PATIENT", { patient: { create: { ...patientData, firstName: "Third", contactNumber: "09990000002" } } });
  const noFileAppointmentPatient = await createUser("PATIENT", { patient: { create: { ...patientData, firstName: "No File Appointment", contactNumber: "09990000003" } } });
  const noFileSchedulePatient = await createUser("PATIENT", { patient: { create: { ...patientData, firstName: "No File Schedule", contactNumber: "09990000004" } } });
  for (const [day, bookingMethod, startTime, endTime] of [[today, "SCHEDULE", "00:00", "23:59"], [date, "APPOINTMENT", "09:00", "12:00"]]) {
    await prisma.doctorSchedule.create({ data: {
      doctorId: doctor.doctor.id, createdById: doctor.id, dayOfWeek: weekdays[new Date(day).getUTCDay()],
      bookingMethod, startTime, endTime, patientBookingOpensAt: "00:00", slotDurationMinutes: 30, maxPatients: 100, effectiveFrom: new Date(today),
    } });
  }
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  const details = { doctorId: doctor.doctor.id, appointmentDate: date, bookingPath: "APPOINTMENT", startTime: "09:00", reasonForVisit: "Fictional consultation", priorityCategory: "PERSON_WITH_DISABILITY" };
  let appointment;
  let claim;
  await check("booking saves a pending per-appointment claim and private supporting ID", async () => {
    const response = await call("/patient/appointments", { user: patient, method: "POST", body: form({ ...details, status: "APPROVED" }), expected: 201 });
    appointment = (await response.json()).appointment;
    assert.equal(appointment.priority.status, "PENDING");
    assert.equal(appointment.priority.category, "PERSON_WITH_DISABILITY");
    assert.equal(appointment.priority.document.fileName, "priority-id.pdf");
    assert.equal(appointment.queue, null);
    assert.equal("documentStoragePath" in appointment.priority.document, false);
    claim = await prisma.priorityRequest.findUniqueOrThrow({ where: { appointmentId: appointment.id } });
    documents.push(claim.documentStoragePath);
    assert.deepEqual(await readPriorityDocument(claim.documentStoragePath), fileBytes);
    const profile = await prisma.patient.findUniqueOrThrow({ where: { id: patient.patient.id } });
    assert.equal(profile.priorityCategory, "SENIOR_CITIZEN", "booking must not edit old profile data");
  });
  const documentUrl = `/doctor/priority-requests/${claim.id}/document`;
  await check("only the assigned secretary can download the private ID", async () => {
    const response = await call(documentUrl, { user: secretary });
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.match(response.headers.get("content-disposition"), /attachment/);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), fileBytes);
    await call(documentUrl, { user: outsider, expected: 404 });
    await call(documentUrl, { user: patient, expected: 403 });
    await call(documentUrl, { user: doctor, expected: 403 });
    await call(documentUrl, { expected: 401 });
    const requests = await (await call("/doctor/appointments?view=REQUESTS", { user: secretary })).json();
    assert.equal(requests.appointments.find((item) => item.id === appointment.id).priority.document.fileName, "priority-id.pdf");
  });
  await check("duplicate booking rolls back the new claim and removes its unused ID", async () => {
    const existingFiles = await fs.readdir(path.dirname(claim.documentStoragePath));
    await call("/patient/appointments", { user: patient, method: "POST", body: form(details), expected: 409 });
    assert.deepEqual(await fs.readdir(path.dirname(claim.documentStoragePath)), existingFiles);
    assert.equal(await prisma.priorityRequest.count({ where: { appointmentId: appointment.id } }), 1);
  });
  await check("invalid categories, file types, signatures and sizes cannot create a visit", async () => {
    const count = await prisma.appointment.count();
    for (const body of [form({ ...details, priorityCategory: "VIP" }), form({ ...details, priorityCategory: "" }), form(details, { bytes: Buffer.from("not an ID"), mime: "application/pdf" }), form(details, { mime: "text/plain" }), form(details, { bytes: Buffer.alloc(5 * 1024 * 1024 + 1) })]) {
      await call("/patient/appointments", { user: secondPatient, method: "POST", body, expected: 400 });
    }
    await call("/patient/appointments", { method: "POST", body: form(details), expected: 401 });
    assert.equal(await prisma.appointment.count(), count);
  });
  await check("check-in links the existing claim and ID instead of creating a duplicate", async () => {
    await prisma.appointment.update({ where: { id: appointment.id }, data: { status: "CONFIRMED", appointmentDate: new Date(today), startTime: getBusinessTimeText(), endTime: "23:59" } });
    await call(`/doctor/appointments/${appointment.id}/queue`, { user: secretary, method: "POST", expected: 201 });
    const linked = await prisma.priorityRequest.findUniqueOrThrow({ where: { appointmentId: appointment.id } });
    assert.equal(linked.id, claim.id);
    assert.ok(linked.queueEntryId);
    assert.equal(linked.documentStoragePath, claim.documentStoragePath);
    assert.equal(linked.status, "PENDING");
  });
  await check("secretary approval is still required before priority applies", async () => {
    const list = await (await call(`/doctor/priority-requests?date=${today}`, { user: secretary })).json();
    const pending = list.requests.find((item) => item.id === claim.id);
    assert.equal(pending.canReview, true);
    assert.equal(pending.document.fileName, "priority-id.pdf");
    await call(`/doctor/priority-requests/${claim.id}/verify`, { user: secretary, method: "PATCH", body: { status: "APPROVED" } });
    const queues = await (await call("/patient/queue", { user: patient })).json();
    assert.equal(queues.queues[0].priority.verificationStatus, "APPROVED");
  });
  await check("None ignores the legacy profile priority and ordinary JSON bookings still work", async () => {
    const response = await call("/patient/appointments", { user: secondPatient, method: "POST", expected: 201, body: { doctorId: doctor.doctor.id, appointmentDate: today, bookingPath: "SCHEDULE", reasonForVisit: "Regular clinic consultation" } });
    const regular = (await response.json()).appointment;
    assert.ok(regular.queue);
    assert.equal(regular.priority, null);
    assert.equal(await prisma.priorityRequest.count({ where: { appointmentId: regular.id } }), 0);
  });
  await check("by-appointment priority without an ID stays pending until secretary approval", async () => {
    const response = await call("/patient/appointments", { user: noFileAppointmentPatient, method: "POST", expected: 201, body: { ...details, startTime: "09:30", priorityCategory: "PREGNANT" } });
    const submitted = (await response.json()).appointment;
    assert.equal(submitted.bookingPath, "APPOINTMENT");
    assert.equal(submitted.queue, null);
    assert.equal(submitted.priority.category, "PREGNANT");
    assert.equal(submitted.priority.status, "PENDING");
    assert.equal(submitted.priority.document, null);
    const submittedClaim = await prisma.priorityRequest.findUniqueOrThrow({ where: { appointmentId: submitted.id } });
    assert.equal(submittedClaim.documentStoragePath, null);
    await prisma.appointment.update({ where: { id: submitted.id }, data: { status: "CONFIRMED", appointmentDate: new Date(today), startTime: getBusinessTimeText(), endTime: "23:59" } });
    await call(`/doctor/appointments/${submitted.id}/queue`, { user: secretary, method: "POST", expected: 201 });
    const pending = await (await call(`/doctor/priority-requests?date=${today}`, { user: secretary })).json();
    const review = pending.requests.find((item) => item.id === submittedClaim.id);
    assert.equal(review.canReview, true);
    assert.equal(review.document, null);
    await call(`/doctor/priority-requests/${submittedClaim.id}/document`, { user: secretary, expected: 404 });
    await call(`/doctor/priority-requests/${submittedClaim.id}/verify`, { user: secretary, method: "PATCH", body: { status: "APPROVED" } });
    const queues = await (await call("/patient/queue", { user: noFileAppointmentPatient })).json();
    assert.equal(queues.queues[0].priority.verificationStatus, "APPROVED");
  });
  await check("by-schedule priority without an ID joins the queue pending secretary approval", async () => {
    const response = await call("/patient/appointments", { user: noFileSchedulePatient, method: "POST", expected: 201, body: { doctorId: doctor.doctor.id, appointmentDate: today, bookingPath: "SCHEDULE", reasonForVisit: "Clinic consultation without an uploaded ID", priorityCategory: "PERSON_WITH_DISABILITY" } });
    const submitted = (await response.json()).appointment;
    assert.equal(submitted.bookingPath, "SCHEDULE");
    assert.ok(submitted.queue);
    assert.equal(submitted.priority.category, "PERSON_WITH_DISABILITY");
    assert.equal(submitted.priority.status, "PENDING");
    assert.equal(submitted.priority.document, null);
    const submittedClaim = await prisma.priorityRequest.findUniqueOrThrow({ where: { appointmentId: submitted.id } });
    assert.equal(submittedClaim.queueEntryId, submitted.queue.id);
    assert.equal(submittedClaim.documentStoragePath, null);
    const pending = await (await call(`/doctor/priority-requests?date=${today}`, { user: secretary })).json();
    const review = pending.requests.find((item) => item.id === submittedClaim.id);
    assert.equal(review.canReview, true);
    assert.equal(review.document, null);
    await call(`/doctor/priority-requests/${submittedClaim.id}/verify`, { user: secretary, method: "PATCH", body: { status: "APPROVED" } });
    const queues = await (await call("/patient/queue", { user: noFileSchedulePatient })).json();
    assert.equal(queues.queues[0].priority.verificationStatus, "APPROVED");
  });
  await check("priority with a supplied ID remains pending until secretary approval", async () => {
    const response = await call("/patient/appointments", { user: thirdPatient, method: "POST", expected: 201, body: form({ doctorId: doctor.doctor.id, appointmentDate: today, bookingPath: "SCHEDULE", reasonForVisit: "Clinic consultation with priority", priorityCategory: "PREGNANT" }) });
    const submitted = (await response.json()).appointment;
    assert.equal(submitted.priority.category, "PREGNANT");
    assert.equal(submitted.priority.status, "PENDING");
    assert.equal(submitted.priority.document.fileName, "priority-id.pdf");
    const submittedClaim = await prisma.priorityRequest.findUniqueOrThrow({ where: { appointmentId: submitted.id } });
    documents.push(submittedClaim.documentStoragePath);
    await call(`/doctor/priority-requests/${submittedClaim.id}/verify`, { user: outsider, method: "PATCH", body: { status: "REJECTED" }, expected: 404 });
    await call(`/doctor/priority-requests/${submittedClaim.id}/verify`, { user: secretary, method: "PATCH", body: { status: "REJECTED" } });
    const rejected = await prisma.priorityRequest.findUniqueOrThrow({ where: { id: submittedClaim.id } });
    assert.equal(rejected.status, "REJECTED");
    assert.equal(rejected.verificationNote, null);
  });
  console.log(`${checks} priority booking integration checks passed.`);
} finally {
  for (const document of documents) await removePriorityDocument(document);
  if (server) await new Promise((resolve) => server.close(resolve));
  // Fixtures live only in the disposable test database; its cluster is removed by the caller.
  await prisma.$disconnect();
  mock.timers.reset();
}
