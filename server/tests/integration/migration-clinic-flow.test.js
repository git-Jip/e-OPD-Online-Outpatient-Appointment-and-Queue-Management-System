import assert from "node:assert/strict";
import { mock } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import { app } from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { getSessionVersion } from "../../src/services/authService.js";
import { createMigrationStagingMiddleware } from "../../src/security/migrationStagingPolicy.js";

assert.match(new URL(env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
assert.equal(env.NODE_ENV, "test");
const dateText = "2098-04-14";
mock.timers.enable({ apis: ["Date"], now: new Date(`${dateText}T09:00:00+08:00`) });
const date = new Date(`${dateText}T00:00:00Z`);
const servers = [];
async function listen(enabled) {
  const wrapper = express();
  wrapper.use(express.json());
  wrapper.use(createMigrationStagingMiddleware({ EOPD_MIGRATION_STAGING: "enabled",
    EOPD_MIGRATION_CLINIC_WRITES: enabled ? "enabled" : "disabled" }));
  wrapper.use(app);
  const server = wrapper.listen(0, "127.0.0.1");
  servers.push(server);
  await new Promise(resolve => server.once("listening", resolve));
  return `http://127.0.0.1:${server.address().port}/api`;
}
function headers(user, role) {
  return { "Content-Type": "application/json", Authorization: "Bearer " + jwt.sign({ role,
    sessionVersion: getSessionVersion(null) }, env.JWT_SECRET, { subject: user.id, expiresIn: "1h" }) };
}

try {
  await ensureSystemRoles();
  const roles = Object.fromEntries((await prisma.role.findMany()).map(role => [role.code, role.id]));
  const consent = { termsAcceptedAt: new Date(), termsVersion: "test" };
  const doctor = await prisma.user.create({ data: { ...consent, email: "clinic-doctor@eopd.test", roleId: roles.DOCTOR,
    doctor: { create: { firstName: "Clinic", lastName: "Doctor", contactNumber: "09170000001",
      licenseNumber: "CLINIC-TEST", specialization: "General Medicine" } },
  }, include: { doctor: true } });
  const patient = await prisma.user.create({ data: { ...consent, email: "clinic-patient@eopd.test", roleId: roles.PATIENT,
    patient: { create: { firstName: "Clinic", lastName: "Patient", contactNumber: "09170000002",
      dateOfBirth: new Date("1990-01-01"), addressLine: "Fictional test address" } },
  }, include: { patient: true } });
  const secretary = await prisma.user.create({ data: { ...consent, email: "clinic-secretary@eopd.test", roleId: roles.DOCTOR_SECRETARY,
    doctorSecretary: { create: { firstName: "Clinic", lastName: "Secretary", contactNumber: "09170000003",
      employeeNumber: "CLINIC-SEC", assignedDoctorId: doctor.doctor.id } },
  } });
  const otherPatient = await prisma.user.create({ data: { ...consent, email: "clinic-other-patient@eopd.test", roleId: roles.PATIENT,
    patient: { create: { firstName: "Other", lastName: "Patient", contactNumber: "09170000004",
      dateOfBirth: new Date("1990-01-01"), addressLine: "Fictional test address" } },
  } });
  const admin = await prisma.user.create({ data: { ...consent, email: "clinic-admin@eopd.test", roleId: roles.ADMIN } });
  await prisma.doctorServicePriceRule.create({ data: { doctorId: doctor.doctor.id, code: "OPD_SCHEDULE_CONSULTATION",
    category: "APPOINTMENT", name: "Test schedule consultation", amount: 200, createdById: doctor.id, updatedById: doctor.id } });
  await prisma.doctorSchedule.create({ data: { doctorId: doctor.doctor.id,
    dayOfWeek: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][date.getUTCDay()],
    startTime: "08:00", endTime: "17:00", patientBookingOpensAt: "00:00", maxPatients: 10,
    bookingMethod: "SCHEDULE", effectiveFrom: date, createdById: doctor.id } });
  const readonly = await listen(false);
  const clinic = await listen(true);
  const input = { doctorId: doctor.doctor.id, appointmentDate: dateText, bookingPath: "SCHEDULE", reasonForVisit: "Clinic workflow test" };
  const book = async (base, actorHeaders) => {
    const response = await fetch(base + "/patient/appointments", { method: "POST", headers: actorHeaders,
      body: JSON.stringify(input) });
    return { status: response.status, body: await response.json() };
  };
  const patientHeaders = headers(patient, "PATIENT");
  assert.equal((await book(readonly, patientHeaders)).status, 403);
  assert.equal(await prisma.appointment.count(), 0);
  assert.equal((await book(clinic, { "Content-Type": "application/json" })).status, 401);
  assert.equal((await book(clinic, headers(doctor, "DOCTOR"))).status, 403);
  const joined = await book(clinic, patientHeaders);
  assert.equal(joined.status, 201, JSON.stringify(joined.body));
  assert.equal(joined.body.appointment.bookingPath, "SCHEDULE");
  assert.equal(joined.body.appointment.queue.queueNumber, 1);
  assert.equal(await prisma.appointment.count(), 1);
  assert.equal(await prisma.queue.count(), 1);
  assert.equal((await book(clinic, patientHeaders)).status, 409);
  assert.equal(await prisma.appointment.count(), 1);
  assert.equal(await prisma.queue.count(), 1);
  const foreignAction = await fetch(clinic + `/doctor/queues/${joined.body.appointment.queue.id}/status`, {
    method: "PATCH", headers: patientHeaders, body: JSON.stringify({ status: "CALLED" }) });
  assert.equal(foreignAction.status, 403);
  const blocked = await fetch(clinic + "/webhooks/paymongo", { method: "POST" });
  assert.equal(blocked.status, 403);
  const perform = async (actor, role, method, route, body, expected = 200) => {
    const response = await fetch(clinic + route, { method, headers: headers(actor, role),
      ...(body ? { body: JSON.stringify(body) } : {}) });
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    return result;
  };
  const appointmentId = joined.body.appointment.id;
  const queueId = joined.body.appointment.queue.id;
  for (const status of ["CALLED", "SERVING"]) {
    await perform(secretary, "DOCTOR_SECRETARY", "PATCH", `/doctor/queues/${queueId}/status`, { status });
  }
  await perform(doctor, "DOCTOR", "PATCH", `/doctor/appointments/${appointmentId}/diagnosis`, { finishConsultation: true });
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: appointmentId } })).status, "COMPLETED");
  const draftBill = await prisma.paymentRecord.findUniqueOrThrow({ where: { appointmentId } });
  const cashPath = `/patient/payments/${draftBill.id}/pay`;
  const cashChoice = { amountPaid: 0, method: "CASH", paymentProvider: "", externalReference: "" };
  await perform(patient, "PATIENT", "PATCH", cashPath, cashChoice, 404);
  await perform(secretary, "DOCTOR_SECRETARY", "POST", `/doctor/appointments/${appointmentId}/payment`, {
    subtotal: 200, totalDiscount: 0, amountPaid: 0, method: "CASH", lineItems: [],
  }, 201);
  const readonlyCash = await fetch(readonly + cashPath, {
    method: "PATCH", headers: patientHeaders, body: JSON.stringify(cashChoice) });
  assert.equal(readonlyCash.status, 403);
  await perform(otherPatient, "PATIENT", "PATCH", cashPath, cashChoice, 404);
  await perform(secretary, "DOCTOR_SECRETARY", "PATCH", cashPath, cashChoice, 403);
  for (const body of [{ ...cashChoice, amountPaid: 200 }, { ...cashChoice, method: "ONLINE" }]) {
    await perform(patient, "PATIENT", "PATCH", cashPath, body, 403);
  }
  const selected = await perform(patient, "PATIENT", "PATCH", cashPath, cashChoice);
  assert.equal(selected.payment.status, "UNPAID");
  assert.equal(selected.payment.amountPaid, 0);
  assert.equal(selected.payment.amountDue, 200);
  assert.equal(selected.payment.method, "CASH");
  assert(selected.payment.onsitePaymentRequestedAt);
  assert.equal(selected.payment.paidAt, null);
  assert.equal(selected.payment.verifiedAt, null);
  const unpaidBill = await prisma.paymentRecord.findUniqueOrThrow({ where: { id: draftBill.id } });
  assert.equal(unpaidBill.status, "UNPAID");
  assert.equal(Number(unpaidBill.amountPaid), 0);
  assert(unpaidBill.onsitePaymentRequestedAt);
  assert.equal(unpaidBill.verifiedById, null);
  assert.equal((await perform(patient, "PATIENT", "GET", "/patient/feedback")).invitation, null);
  await perform(secretary, "DOCTOR_SECRETARY", "POST", `/doctor/appointments/${appointmentId}/payment`, {
    subtotal: 200, totalDiscount: 0, amountPaid: 200, method: "CASH", lineItems: [],
  }, 201);
  const paidBill = await prisma.paymentRecord.findUniqueOrThrow({ where: { id: draftBill.id } });
  assert.equal(paidBill.status, "VERIFIED");
  assert.equal(Number(paidBill.amountPaid), 200);
  assert.equal(paidBill.verifiedById, secretary.id);
  assert(paidBill.verifiedAt);
  await perform(patient, "PATIENT", "PATCH", cashPath, cashChoice, 409);
  assert.equal((await perform(patient, "PATIENT", "GET", "/patient/feedback")).invitation.id, appointmentId);
  const submitted = await perform(patient, "PATIENT", "POST", "/patient/feedback", { appointmentId, rating: 5 });
  await perform(admin, "ADMIN", "PATCH", `/admin/feedback/${submitted.feedback.id}`, { status: "PUBLISHED", revision: 0 });
  assert.equal((await perform(patient, "PATIENT", "GET", "/patient/feedback")).submitted, true);
  console.log("PASS Clinic joining requires opt-in, authentication and the patient role; creates one queue entry; rejects duplicate visits, cross-role updates and provider callbacks.");
  console.log("PASS Clinic testing supports calling/serving, finishing without diagnosis, onsite payment, patient feedback and authorized publication.");
  console.log("PASS Patient cash selection preserves an unpaid bill until secretary collection and rejects unposted bills, other patients, non-patient roles and payment claims.");
} finally {
  await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
  mock.timers.reset();
  await prisma.$disconnect();
}
