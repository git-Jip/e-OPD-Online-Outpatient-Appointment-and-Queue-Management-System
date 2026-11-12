import assert from "node:assert/strict";
import { once } from "node:events";
import { mock } from "node:test";
import jwt from "jsonwebtoken";
import { app } from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/config/prisma.js";
import { getSessionVersion } from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

assert.equal(env.NODE_ENV, "test");
assert.match(new URL(env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
const date = "2098-04-14";
const nextDate = "2098-04-15";
const clock = (day = date, time = "09:00") => new Date(`${day}T${time}:00+08:00`);
mock.timers.enable({ apis: ["Date"], now: clock() });
let server;
let baseUrl;
let checks = 0;
const check = async (name, action) => { await action(); checks++; console.log(`PASS ${name}`); };
const consent = { termsAcceptedAt: new Date(), termsVersion: "test" };

function tokenFor(user, role) {
  return jwt.sign({ role, sessionVersion: getSessionVersion(user.passwordHash) }, env.JWT_SECRET, {
    subject: user.id, expiresIn: "5m",
  });
}

async function request(user, role, { path = "/doctor/queue-display", expected = 200 } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: user ? { Authorization: `Bearer ${tokenFor(user, role)}` } : {},
  });
  const result = await response.json();
  assert.equal(response.status, expected, result.message ?? "Unexpected response");
  if (expected === 200) assert.equal(response.headers.get("cache-control"), "no-store");
  return result;
}

try {
  await ensureSystemRoles();
  const roles = Object.fromEntries((await prisma.role.findMany()).map((role) => [role.code, role.id]));
  const account = (role, name, profile = {}) => prisma.user.create({ data: {
    ...consent, email: `display-${name}@eopd.test`, roleId: roles[role], ...profile,
  }, include: { doctor: true, patient: true, doctorSecretary: true } });
  const doctorUser = await account("DOCTOR", "doctor", { doctor: { create: {
    firstName: "Private", lastName: "Doctor", licenseNumber: "DISPLAY-DOCTOR", contactNumber: "09170000001",
    specialization: "Pediatrics", roomNumber: "104",
  } } });
  const otherDoctor = await account("DOCTOR", "other-doctor", { doctor: { create: {
    firstName: "Another", lastName: "Doctor", licenseNumber: "DISPLAY-OTHER", contactNumber: "09170000002",
    specialization: "Internal Medicine", roomNumber: "105",
  } } });
  const secretary = await account("DOCTOR_SECRETARY", "secretary", { doctorSecretary: { create: {
    firstName: "Display", lastName: "Secretary", contactNumber: "09170000003", employeeNumber: "DISPLAY-SECRETARY",
    assignedDoctorId: doctorUser.doctor.id,
  } } });
  const staff = await account("OPD_STAFF", "staff");
  const admin = await account("ADMIN", "admin");
  const patient = await account("PATIENT", "patient", { patient: { create: {
    firstName: "Confidential", lastName: "Patient", contactNumber: "09170000004", dateOfBirth: new Date("1990-01-01"),
    addressLine: "Private address",
  } } });

  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const get = (path) => request(secretary, "DOCTOR_SECRETARY", { path });
  const expectedEmpty = { queueDate: date, specialization: "Pediatrics", roomNumber: "104", status: "IDLE", current: null,
    consultationInProgress: false, nextQueueNumbers: [] };

  await check("no session is a clean empty display", async () => {
    assert.deepEqual(await get(), { display: expectedEmpty });
  });

  const weekday = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][new Date(`${date}T00:00:00Z`).getUTCDay()];
  const schedule = await prisma.doctorSchedule.create({ data: {
    doctorId: doctorUser.doctor.id, dayOfWeek: weekday, startTime: "00:00", endTime: "23:59",
    effectiveFrom: new Date(`${date}T00:00:00Z`), bookingMethod: "SCHEDULE", createdById: doctorUser.id,
  } });
  const session = await prisma.queueSession.create({ data: {
    doctorId: doctorUser.doctor.id, queueDate: new Date(`${date}T00:00:00Z`), openedById: secretary.id,
    lastIssuedNumber: 99,
  } });
  const rows = [];
  for (const [index, [number, status, bookingPath]] of [
    [99, "CALLED", "SCHEDULE"], [7, "WAITING", "SCHEDULE"], [2, "WAITING", "SCHEDULE"],
    [8, "WAITING", "SCHEDULE"], [1, "WAITING", "SCHEDULE"], [6, "WAITING", "APPOINTMENT"],
    [3, "SKIPPED", "SCHEDULE"], [4, "COMPLETED", "SCHEDULE"], [5, "CANCELLED", "SCHEDULE"],
  ].entries()) {
    const appointment = await prisma.appointment.create({ data: {
      doctorId: doctorUser.doctor.id, patientId: patient.patient.id, bookedById: patient.id,
      appointmentDate: new Date(`${date}T00:00:00Z`), startTime: `0${index}:00`, endTime: "23:59",
      bookingPath, source: "ONLINE", status: status === "COMPLETED" ? "COMPLETED" : status === "CANCELLED" ? "CANCELLED" : "IN_QUEUE",
      reasonForVisit: "Confidential concern", diagnosis: "Confidential diagnosis",
    } });
    const queue = await prisma.queue.create({ data: {
      queueSessionId: session.id, appointmentId: appointment.id, patientId: patient.patient.id,
      queueNumber: number, status, createdById: secretary.id,
      ...(number === 2 ? { priorityRequest: { create: { patientId: patient.patient.id, appointmentId: appointment.id,
        category: "PERSON_WITH_DISABILITY", status: "APPROVED", verifiedById: secretary.id, verifiedAt: new Date() } } } : {}),
    } });
    rows.push({ appointment, queue });
  }
  await prisma.queueSession.update({ where: { id: session.id }, data: {
    scheduleQueueOrder: [rows[1], rows[2], rows[3], rows[4]].map((row) => row.queue.id),
  } });
  await prisma.queueSession.create({ data: {
    doctorId: otherDoctor.doctor.id, queueDate: new Date(`${date}T00:00:00Z`), openedById: secretary.id,
    queues: { create: { patientId: patient.patient.id, queueNumber: 12345, status: "CALLED", createdById: secretary.id } },
  } });

  await check("assigned clinic details and up to three queue numbers are projected in shared board order", async () => {
    const snapshot = async () => ({
      queues: await prisma.queue.findMany({ orderBy: { id: "asc" } }),
      sessions: await prisma.queueSession.findMany({ orderBy: { id: "asc" } }),
      audits: await prisma.auditTrail.count(), notices: await prisma.notification.count(),
    });
    const before = await snapshot();
    const result = await get();
    assert.deepEqual(result, { display: { ...expectedEmpty, status: "OPEN", current: { queueNumber: 99, status: "CALLED" },
      nextQueueNumbers: [7, 2, 8] } });
    assert.deepEqual(await snapshot(), before, "Refreshing must not call, serve, assign, or notify a patient");
    for (const secret of [patient.id, patient.patient.id, patient.email, "Confidential", "09170000004", "Private", session.id,
      otherDoctor.doctor.specialization,
      "PERSON_WITH_DISABILITY", "diagnosis", "appointment", "patientId", "priority"]) {
      assert.ok(!JSON.stringify(result).includes(secret), `Display leaked ${secret}`);
    }
  });

  await check("query parameters cannot select a different doctor or date", async () => {
    assert.deepEqual(await get(`/doctor/queue-display?doctorId=${otherDoctor.doctor.id}&date=${nextDate}`), await get());
  });

  await check("called and serving numbers update, while appointments never expose internal numbers", async () => {
    await prisma.queue.update({ where: { id: rows[0].queue.id }, data: { status: "SERVING" } });
    assert.deepEqual((await get()).display.current, { queueNumber: 99, status: "SERVING" });
    await prisma.queue.update({ where: { id: rows[0].queue.id }, data: { status: "COMPLETED" } });
    await prisma.queue.update({ where: { id: rows[5].queue.id }, data: { status: "SERVING" } });
    assert.deepEqual((await get()).display, { ...expectedEmpty, status: "OPEN", consultationInProgress: true,
      nextQueueNumbers: [7, 2, 8] });
    await prisma.queue.update({ where: { id: rows[5].queue.id }, data: { status: "COMPLETED" } });
    assert.deepEqual((await get()).display.current, null);
  });

  await check("pausing and closing clear all advertised numbers", async () => {
    for (const status of ["PAUSED", "CLOSED"]) {
      await prisma.queueSession.update({ where: { id: session.id }, data: { status } });
      assert.deepEqual((await get()).display, { ...expectedEmpty, status });
    }
    await prisma.queueSession.update({ where: { id: session.id }, data: { status: "OPEN" } });
  });

  await check("authentication, role, permission and secretary activation gates apply", async () => {
    await request(null, null, { expected: 401 });
    for (const [user, role] of [[doctorUser, "DOCTOR"], [staff, "OPD_STAFF"], [admin, "ADMIN"], [patient, "PATIENT"]]) {
      await request(user, role, { expected: 403 });
    }
    const permission = await prisma.permission.findUniqueOrThrow({ where: { code: "DOCTOR_MODULE_ACCESS" } });
    const grant = { roleId: roles.DOCTOR_SECRETARY, permissionId: permission.id };
    await prisma.rolePermission.delete({ where: { roleId_permissionId: grant } });
    await request(secretary, "DOCTOR_SECRETARY", { expected: 403 });
    await prisma.rolePermission.create({ data: grant });
    await prisma.doctorSecretary.update({ where: { userId: secretary.id }, data: { isActive: false } });
    await request(secretary, "DOCTOR_SECRETARY", { expected: 404 });
    await prisma.doctorSecretary.update({ where: { userId: secretary.id }, data: { isActive: true } });
    await prisma.user.update({ where: { id: secretary.id }, data: { status: "INACTIVE" } });
    await request(secretary, "DOCTOR_SECRETARY", { expected: 401 });
    await prisma.user.update({ where: { id: secretary.id }, data: { status: "ACTIVE" } });
  });

  await check("clinic closure lifecycle clears ended queues and day rollover never repeats yesterday", async () => {
    await prisma.doctorSchedule.update({ where: { id: schedule.id }, data: { endTime: "08:00" } });
    assert.equal((await get()).display.status, "CLOSED");
    assert.deepEqual((await get()).display.nextQueueNumbers, []);
    mock.timers.setTime(clock(nextDate).getTime());
    assert.deepEqual((await get()).display, { ...expectedEmpty, queueDate: nextDate });
  });
  console.log(`${checks} queue display checks passed.`);
} finally {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await prisma.$disconnect();
  mock.timers.reset();
}
