import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mock } from "node:test";
import jwt from "jsonwebtoken";
import { app } from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/config/prisma.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { getSessionVersion } from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

// Run with tests/run-disposable-integration-test.js to keep clinic data isolated.
const databaseUrl = new URL(env.DATABASE_URL);
assert.equal(env.NODE_ENV, "test");
assert.ok(["localhost", "127.0.0.1"].includes(databaseUrl.hostname));
assert.match(databaseUrl.pathname, /_test$/u);
const tag = randomUUID().slice(0, 8);
const today = getBusinessDateText();
mock.timers.enable({ apis: ["Date"], now: new Date(`${today}T07:15:00+08:00`) });
const day = (offset) => {
  const result = new Date(`${today}T00:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() + offset);
  return result;
};
const closed = ["COMPLETED", "CANCELLED", "NO_SHOW", "EXPIRED", "REJECTED"];
let server;

async function createUser(roleCode, label, profile) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  return prisma.user.create({ data: {
    email: `queue-history-${tag}-${label}@eopd.test`, roleId: role.id,
    termsAcceptedAt: new Date(), termsVersion: "1.0", ...profile,
  }, include: { doctor: true, patient: true, doctorSecretary: true } });
}
const token = (user, role) => jwt.sign({ role, sessionVersion: getSessionVersion(null) }, env.JWT_SECRET,
  { subject: user.id, expiresIn: "1h" });

try {
  await ensureSystemRoles();
  const doctor = await createUser("DOCTOR", "doctor", { doctor: { create: {
    firstName: "History", lastName: "Doctor", contactNumber: `DOC-${tag}`,
    licenseNumber: `DOC-${tag}`, specialization: "General Medicine",
  } } });
  const otherDoctor = await createUser("DOCTOR", "other-doctor", { doctor: { create: {
    firstName: "Other", lastName: "Doctor", contactNumber: `OTHER-${tag}`,
    licenseNumber: `OTHER-${tag}`, specialization: "General Medicine",
  } } });
  const secretary = await createUser("DOCTOR_SECRETARY", "secretary", { doctorSecretary: { create: {
    firstName: "History", lastName: "Secretary", contactNumber: `SEC-${tag}`,
    employeeNumber: `SEC-${tag}`, assignedDoctorId: doctor.doctor.id,
  } } });
  const patient = await createUser("PATIENT", "patient", { patient: { create: {
    firstName: "Clara", middleName: "Marie", lastName: "Reyes", suffix: "Jr",
    contactNumber: `PAT-${tag}`, addressLine: "Test address", dateOfBirth: new Date("1990-01-01"),
  } } });
  const appointment = async (overrides = {}) => prisma.appointment.create({ data: {
    patientId: patient.patient.id, doctorId: doctor.doctor.id, bookedById: patient.id,
    appointmentDate: day(0), startTime: "09:00", endTime: "09:30", source: "WALK_IN",
    bookingPath: "SCHEDULE", status: "COMPLETED", reasonForVisit: "History fixture",
    diagnosis: "Recorded diagnosis", ...overrides,
  } });
  const expected = [];
  for (let index = 0; index < 12; index++) {
    expected.push(await appointment({
      appointmentDate: day(index < 10 ? 0 : -3),
      startTime: `09:${String(index).padStart(2, "0")}`,
      status: closed[index % closed.length],
      // Identical registration times exercise the deterministic ID tie-break.
      createdAt: new Date(Date.now() - (index < 2 ? 0 : index * 1000)),
    }));
  }
  const currentSession = await prisma.queueSession.create({ data: {
    doctorId: doctor.doctor.id, queueDate: day(0), openedById: secretary.id, lastIssuedNumber: 10,
  } });
  await prisma.queue.createMany({ data: [8, 4, 6, 2, 1, 7, 3, 10].map((queueNumber, index) => ({
    queueSessionId: currentSession.id, appointmentId: expected[index].id, patientId: patient.patient.id,
    queueNumber, status: "COMPLETED", createdById: secretary.id,
  })) });
  const pastSession = await prisma.queueSession.create({ data: {
    doctorId: doctor.doctor.id, queueDate: day(-3), openedById: secretary.id, lastIssuedNumber: 71,
  } });
  await prisma.queue.create({ data: {
    queueSessionId: pastSession.id, appointmentId: expected[11].id, patientId: patient.patient.id,
    queueNumber: 71, status: "CANCELLED", createdById: secretary.id,
  } });
  const future = await appointment({ appointmentDate: day(1) });
  const booked = await appointment({ appointmentDate: day(-1), bookingPath: "APPOINTMENT", startTime: "10:00" });
  const active = await appointment({ status: "IN_QUEUE", startTime: "11:00" });
  expected.sort((left, right) => right.appointmentDate - left.appointmentDate ||
    right.createdAt - left.createdAt || right.id.localeCompare(left.id));
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/doctor/appointments`;
  const doctorToken = token(doctor, "DOCTOR");
  const read = async (query, accessToken = doctorToken, expectedStatus = 200) => {
    const response = await fetch(`${base}?${new URLSearchParams(query)}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const result = await response.json();
    assert.equal(response.status, expectedStatus, JSON.stringify(result));
    return result;
  };

  const tomorrow = day(1).toISOString().slice(0, 10);
  const emptySession = await prisma.queueSession.create({ data: {
    doctorId: otherDoctor.doctor.id, queueDate: day(1), openedById: otherDoctor.id, status: "PAUSED",
  } });
  const otherQueue = await read({ date: tomorrow }, token(otherDoctor, "DOCTOR"));
  assert.deepEqual(otherQueue.appointments, []);
  assert.deepEqual(otherQueue.queueSession, {
    id: emptySession.id, status: "PAUSED", currentlyServingNumber: null,
    doctorId: otherDoctor.doctor.id, queueDate: tomorrow,
  });
  const secretaryQueue = await read({ date: tomorrow }, token(secretary, "DOCTOR_SECRETARY"));
  assert.equal(secretaryQueue.queueSession, null);

  const otherToken = token(otherDoctor, "DOCTOR");
  const noDays = await read({ view: "QUEUE_HISTORY_DAY" }, otherToken);
  assert.deepEqual(noDays, {
    appointments: [], summary: { total: 0 }, pageInfo: { page: 1, pageSize: 10, total: 0, pageCount: 1 },
    visitDate: null, previousVisitDate: null, nextVisitDate: null,
  });
  const foreign = await appointment({ doctorId: otherDoctor.doctor.id, appointmentDate: day(-1) });

  const first = await read({ view: "QUEUE_HISTORY", doctorId: otherDoctor.doctor.id, bookingPath: "APPOINTMENT", scope: "ACTIVE" });
  assert.deepEqual(first.pageInfo, { page: 1, pageSize: 10, total: 12, pageCount: 2 });
  assert.deepEqual(first.appointments.map((row) => row.id), expected.slice(0, 10).map((row) => row.id));
  assert.equal(first.summary.total, 12);
  assert.equal(first.summary.COMPLETED, 3);
  assert.ok(first.appointments.every((row) => row.bookingPath === "SCHEDULE" && closed.includes(row.status) && row.appointmentDate <= today));
  const second = await read({ view: "QUEUE_HISTORY", page: 2 }, token(secretary, "DOCTOR_SECRETARY"));
  assert.deepEqual(second.appointments.map((row) => row.id), expected.slice(10).map((row) => row.id));
  assert.deepEqual(second.pageInfo, { page: 2, pageSize: 10, total: 12, pageCount: 2 });
  assert.equal(second.appointments[0].patient.name, "Clara Marie Reyes Jr");
  assert.equal(second.appointments[0].diagnosis, "Recorded diagnosis");
  const queuedHistory = second.appointments.find((row) => row.queue);
  assert.equal(queuedHistory.queue.queueNumber, 71);
  assert.equal(queuedHistory.queue.status, "CANCELLED");
  assert.equal(queuedHistory.queue.session.status, "CLOSED");
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: pastSession.id } })).status, "CLOSED");
  assert.ok(![...first.appointments, ...second.appointments].some((row) => [foreign.id, future.id, booked.id, active.id].includes(row.id)));
  assert.equal(Object.hasOwn(first, "visitDate"), false);

  const olderDay = day(-3).toISOString().slice(0, 10);
  const gapDay = day(-1).toISOString().slice(0, 10);
  const readDay = (query = {}) => read({ view: "QUEUE_HISTORY_DAY", ...query }, token(secretary, "DOCTOR_SECRETARY"));
  const queueNumbers = (result) => result.appointments.map((row) => row.queue?.queueNumber ?? null);
  const latest = await readDay({ pageSize: 5 });
  assert.equal(latest.visitDate, today);
  assert.equal(latest.previousVisitDate, olderDay);
  assert.equal(latest.nextVisitDate, null);
  assert.deepEqual(latest.pageInfo, { page: 1, pageSize: 5, total: 10, pageCount: 2 });
  assert.deepEqual(queueNumbers(latest), [1, 2, 3, 4, 6]);
  const latestNextPage = await readDay({ date: today, pageSize: 5, page: 2 });
  assert.deepEqual(queueNumbers(latestNextPage), [7, 8, 10, null, null]);
  assert.deepEqual(latestNextPage.appointments.slice(-2).map((row) => row.id), expected.slice(8, 10).map((row) => row.id));
  const earlier = await readDay({ date: olderDay });
  assert.equal(earlier.visitDate, olderDay);
  assert.equal(earlier.previousVisitDate, null);
  assert.equal(earlier.nextVisitDate, today);
  assert.deepEqual(earlier.appointments.map((row) => row.id), [expected[11].id, expected[10].id]);
  const noMatches = await readDay({ date: olderDay, search: "missing patient", status: "NO_SHOW" });
  assert.equal(noMatches.visitDate, olderDay);
  assert.equal(noMatches.nextVisitDate, today);
  assert.deepEqual(noMatches.appointments, []);
  const gap = await readDay({ date: gapDay });
  assert.equal(gap.visitDate, gapDay);
  assert.equal(gap.previousVisitDate, olderDay);
  assert.equal(gap.nextVisitDate, today);
  assert.deepEqual(gap.appointments, []);
  const otherLatest = await read({ view: "QUEUE_HISTORY_DAY" }, otherToken);
  assert.equal(otherLatest.visitDate, gapDay);
  assert.deepEqual(otherLatest.appointments.map((row) => row.id), [foreign.id]);
  await read({ view: "QUEUE_HISTORY_DAY", date: tomorrow }, doctorToken, 400);
  await read({ view: "QUEUE_HISTORY_DAY", status: "IN_QUEUE" }, doctorToken, 400);
  await read({ view: "QUEUE_HISTORY_DAY" }, token(patient, "PATIENT"), 403);

  const selected = await read({ view: "QUEUE_HISTORY", date: today, status: "CANCELLED", search: "  REYES clara  ", pageSize: 1, page: 2 });
  const matches = expected.filter((row) => row.appointmentDate.getTime() === day(0).getTime() && row.status === "CANCELLED");
  assert.deepEqual(selected.pageInfo, { page: 2, pageSize: 1, total: matches.length, pageCount: matches.length });
  assert.deepEqual(selected.appointments.map((row) => row.id), [matches[1].id]);
  assert.equal(selected.summary.CANCELLED, matches.length);
  for (const query of [{ search: "missing patient" }, { date: day(1).toISOString().slice(0, 10) }]) {
    const empty = await read({ view: "QUEUE_HISTORY", ...query });
    assert.deepEqual(empty.pageInfo, { page: 1, pageSize: 10, total: 0, pageCount: 1 });
    assert.deepEqual(empty.appointments, []);
  }
  await read({ view: "QUEUE_HISTORY", search: patient.patient.contactNumber }).then((result) => assert.equal(result.pageInfo.total, 0));
  for (const query of [{ page: 0 }, { page: 100001 }, { pageSize: 51 }, { pageSize: 0 }, { pageSize: "bad" }, { status: "IN_QUEUE" }, { status: "ALL" }]) {
    await read({ view: "QUEUE_HISTORY", ...query }, doctorToken, 400);
  }
  await read({ view: "QUEUE_HISTORY" }, token(patient, "PATIENT"), 403);

  const legacy = await read({ view: "TODAY", scope: "ACTIVE" });
  assert.deepEqual(legacy.appointments.map((row) => row.id), [active.id]);
  assert.equal(Object.hasOwn(legacy, "pageInfo"), false);
  const oldHistory = await read({ view: "HISTORY" });
  assert.ok(oldHistory.appointments.every((row) => row.appointmentDate < today));
  await read({ view: "HISTORY", date: today }, doctorToken, 400);

  // Existing read-triggered lifecycle resolution must run before the new history query.
  const overdue = await appointment({ appointmentDate: day(-2), status: "IN_QUEUE" });
  const lifecycle = await read({ view: "QUEUE_HISTORY", date: day(-2).toISOString().slice(0, 10) });
  assert.equal(lifecycle.appointments[0].id, overdue.id);
  assert.equal(lifecycle.appointments[0].status, "NO_SHOW");
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: overdue.id } })).status, "NO_SHOW");
  console.log("Queue history API passed: doctor scope, day navigation, terminal schedule visits, today/past filtering, search, deterministic server pagination, validation, secretary access, legacy views, and lifecycle resolution.");
} finally {
  if (server) await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
  mock.timers.reset();
}
