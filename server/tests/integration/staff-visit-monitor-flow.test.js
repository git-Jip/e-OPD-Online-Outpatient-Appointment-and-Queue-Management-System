import assert from "node:assert/strict";
import { once } from "node:events";
import jwt from "jsonwebtoken";
import { app } from "../../src/app.js";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/config/prisma.js";
import { getSessionVersion } from "../../src/services/authService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

// This fixture must never write to the application's configured database.
assert.equal(env.NODE_ENV, "test");
const databaseUrl = new URL(env.DATABASE_URL);
assert.ok(["localhost", "127.0.0.1"].includes(databaseUrl.hostname));
assert.match(databaseUrl.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);

const date = "2098-04-14";
const nextDate = "2098-04-15";
const consent = { termsAcceptedAt: new Date(), termsVersion: "test" };
let sequence = 0;
let server;
let baseUrl;
let checks = 0;
const id = () => `10000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
const ids = (rows) => rows.map((row) => row.id);
const check = async (name, action) => {
  await action();
  checks++;
  console.log(`PASS ${name}`);
};

function tokenFor(user, role) {
  // The integration runner enables the local test-only authentication harness.
  return jwt.sign({ role, sessionVersion: getSessionVersion(user.passwordHash) }, env.JWT_SECRET, {
    subject: user.id,
    expiresIn: "5m",
  });
}

async function request(path, { token, method = "GET", body, expected = 200 } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  assert.equal(response.status, expected, `${method} ${path}: ${result.message ?? "unexpected status"}`);
  return result;
}

try {
  await ensureSystemRoles();
  const roles = Object.fromEntries((await prisma.role.findMany()).map((role) => [role.code, role.id]));
  async function account(role, name, profile = {}) {
    return prisma.user.create({
      data: { ...consent, email: `visit-monitor-${name}@eopd.test`, roleId: roles[role], ...profile },
      include: { doctor: true, patient: true },
    });
  }
  async function doctor(name, specialization) {
    return account("DOCTOR", name, { doctor: { create: {
      firstName: "Monitor", lastName: name, licenseNumber: `MONITOR-${name}`,
      contactNumber: `0917000000${["Appointments", "Queue", "Other"].indexOf(name) + 1}`,
      specialization, roomNumber: `Room ${name}`,
    } } });
  }
  const listDoctor = await doctor("Appointments", "General Medicine");
  const queueDoctor = await doctor("Queue", "General Medicine");
  const otherDoctor = await doctor("Other", "Pediatrics");
  const staff = await account("OPD_STAFF", "staff", { opdStaff: { create: {
    firstName: "Monitor", lastName: "Staff", employeeNumber: "MONITOR-STAFF",
    contactNumber: "09170000002", position: "OPD Staff",
  } } });
  const secretary = await account("DOCTOR_SECRETARY", "secretary", { doctorSecretary: { create: {
    firstName: "Monitor", lastName: "Secretary", employeeNumber: "MONITOR-SECRETARY",
    contactNumber: "09170000003", assignedDoctorId: queueDoctor.doctor.id,
  } } });
  const admin = await account("ADMIN", "admin");
  const staffToken = tokenFor(staff, "OPD_STAFF");

  async function visit(doctorUser, name, details = {}) {
    const patientUser = await account("PATIENT", name, { patient: { create: {
      firstName: "Monitor", lastName: name, dateOfBirth: new Date("1990-01-01"),
      contactNumber: "09170000004", addressLine: "Disposable fixture",
    } } });
    const appointment = await prisma.appointment.create({ data: {
      id: id(), doctorId: doctorUser.doctor.id, patientId: patientUser.patient.id,
      bookedById: patientUser.id, appointmentDate: new Date(`${date}T00:00:00Z`),
      startTime: "09:00", endTime: "09:30", source: "ONLINE", bookingPath: "APPOINTMENT",
      status: "CONFIRMED", reasonForVisit: `Concern for ${name}`, ...details,
    } });
    return { appointment, patientUser };
  }

  const specifications = [
    ["PENDING", "09:00", "APPOINTMENT", "ONLINE", 3],
    ["CONFIRMED", "09:00", "APPOINTMENT", "WALK_IN", 2],
    ["CHECKED_IN", "08:00", "SCHEDULE", "ONLINE", 7],
    ["IN_QUEUE", "10:00", "SCHEDULE", "WALK_IN", 1],
    ["IN_CONSULTATION", "11:00", "APPOINTMENT", "ONLINE", 9],
    ["PENDING", "06:00", "APPOINTMENT", "WALK_IN", 5, nextDate],
    ["COMPLETED", "12:00", "SCHEDULE", "ONLINE", 4],
    ["CANCELLED", "12:00", "APPOINTMENT", "WALK_IN", 6],
    ["NO_SHOW", "12:00", "SCHEDULE", "WALK_IN", 6],
    ["REJECTED", "11:00", "APPOINTMENT", "ONLINE", 10],
    ["EXPIRED", "08:00", "SCHEDULE", "ONLINE", 8, nextDate],
  ];
  const visits = [];
  for (const [index, [status, startTime, bookingPath, source, createdDay, visitDate = date]] of specifications.entries()) {
    visits.push(await visit(listDoctor, `list-${index + 1}`, {
      status, startTime, endTime: "13:00", bookingPath, source,
      appointmentDate: new Date(`${visitDate}T00:00:00Z`),
      createdAt: new Date(`2097-01-${String(createdDay).padStart(2, "0")}T00:00:00Z`),
      ...(status === "COMPLETED" ? { diagnosis: "Completed fixture diagnosis" } : {}),
    }));
  }
  const visitIds = (...numbers) => numbers.map((number) => visits[number - 1].appointment.id);

  const session = await prisma.queueSession.create({ data: {
    doctorId: queueDoctor.doctor.id, queueDate: new Date(`${date}T00:00:00Z`),
    openedById: secretary.id, lastIssuedNumber: 8, currentlyServingNumber: 6,
  } });
  const queueRows = [];
  for (let number = 1; number <= 8; number++) {
    const bookingPath = [6, 7].includes(number) ? "APPOINTMENT" : "SCHEDULE";
    const queueStatus = number === 6 ? "SERVING" : number === 8 ? "COMPLETED" : "WAITING";
    const row = await visit(queueDoctor, `queue-${number}`, {
      bookingPath, source: number % 2 ? "ONLINE" : "WALK_IN", startTime: "08:00", endTime: "12:00",
      status: queueStatus === "SERVING" ? "IN_CONSULTATION" : queueStatus === "COMPLETED" ? "COMPLETED" : "IN_QUEUE",
      ...(number === 8 ? { diagnosis: "Read-only completed queue diagnosis" } : {}),
    });
    const claimStatus = { 3: "APPROVED", 4: "PENDING", 5: "REJECTED" }[number];
    const queue = await prisma.queue.create({ data: {
      queueSessionId: session.id, appointmentId: row.appointment.id, patientId: row.patientUser.patient.id,
      queueNumber: number, status: queueStatus, createdById: secretary.id,
      ...(claimStatus ? { priorityRequest: { create: {
        patientId: row.patientUser.patient.id, appointmentId: row.appointment.id,
        category: "PERSON_WITH_DISABILITY", status: claimStatus,
      } } } : {}),
    } });
    queueRows.push({ ...row, queue });
  }
  await prisma.queueSession.update({ where: { id: session.id }, data: {
    scheduleQueueOrder: queueRows.slice(0, 5).map((row) => row.queue.id),
  } });
  const otherSession = await prisma.queueSession.create({ data: {
    doctorId: otherDoctor.doctor.id, queueDate: new Date(`${date}T00:00:00Z`),
    openedById: staff.id, status: "PAUSED",
  } });
  await prisma.queueSession.create({ data: {
    doctorId: queueDoctor.doctor.id, queueDate: new Date(`${nextDate}T00:00:00Z`), openedById: secretary.id,
  } });

  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const listPath = `/staff/appointments?doctorId=${listDoctor.doctor.id}`;
  const queuePath = `/staff/visit-monitor/queues?date=${date}`;
  const get = (path) => request(path, { token: staffToken });

  const datesPath = "/staff/visit-monitor/dates";
  await check("visit calendar dates cover all matching visits independently of list paging and selected date", async () => {
    const scoped = `${datesPath}?doctorId=${listDoctor.doctor.id}`;
    assert.deepEqual(await get(`${scoped}&view=APPOINTMENTS&limit=1&date=${date}`), { dates: [date, nextDate] });
    assert.deepEqual(await get(`${scoped}&view=APPOINTMENTS&patient=list-6`), { dates: [nextDate] });
    assert.deepEqual(await get(`${scoped}&view=APPOINTMENTS&patient=list-3`), { dates: [] });
    assert.deepEqual(await get(`${scoped}&view=APPOINTMENTS&source=ONLINE&status=PENDING`), { dates: [date] });
    assert.deepEqual(await get(`${scoped}&view=APPOINTMENTS&specialization=Pediatrics`), { dates: [] });
    assert.deepEqual(await get(`${scoped}&view=APPOINTMENTS&status=COMPLETED`), { dates: [] });
    assert.deepEqual(await get(`${scoped}&view=HISTORY`), { dates: [date, nextDate] });
    assert.deepEqual(await get(`${scoped}&view=HISTORY&bookingPath=APPOINTMENT&source=WALK_IN`), { dates: [date] });
    assert.deepEqual(await get(`${scoped}&view=HISTORY&status=EXPIRED`), { dates: [nextDate] });
    assert.deepEqual(await get(`${scoped}&view=HISTORY&status=CONFIRMED`), { dates: [] });
  });

  await check("clinic calendar excludes empty sessions and hidden patients while retaining a booked patient being served", async () => {
    const scoped = `${datesPath}?view=QUEUE&doctorId=${queueDoctor.doctor.id}`;
    assert.deepEqual(await get(scoped), { dates: [date] });
    assert.deepEqual(await get(`${scoped}&patient=queue-1`), { dates: [date] });
    assert.deepEqual(await get(`${scoped}&patient=queue-6`), { dates: [date] });
    for (const patient of ["queue-7", "queue-8", "missing"]) assert.deepEqual(await get(`${scoped}&patient=${patient}`), { dates: [] });
    assert.deepEqual(await get(`${datesPath}?view=QUEUE&specialization=Pediatrics`), { dates: [] });
    assert.deepEqual(await get(`${datesPath}?view=QUEUE&doctorId=${otherDoctor.doctor.id}`), { dates: [] });
  });

  await check("active visits paginate by visit date/time with stable equal-time ties", async () => {
    const found = [];
    let cursor;
    do {
      const page = await get(`${listPath}&view=ACTIVE&limit=2${cursor ? `&cursor=${cursor}` : ""}`);
      found.push(...ids(page.appointments));
      cursor = page.nextCursor;
    } while (cursor);
    assert.deepEqual(found, visitIds(3, 1, 2, 4, 5, 6));
    assert.equal(new Set(found).size, found.length);
    assert.deepEqual(ids((await get(`${listPath}&view=ACTIVE&date=${date}`)).appointments), visitIds(3, 1, 2, 4, 5));
  });

  await check("history includes every closed outcome and retains both visit methods", async () => {
    const first = await get(`${listPath}&view=HISTORY&limit=2`);
    const second = await get(`${listPath}&view=HISTORY&limit=2&cursor=${first.nextCursor}`);
    const third = await get(`${listPath}&view=HISTORY&limit=2&cursor=${second.nextCursor}`);
    assert.deepEqual([...ids(first.appointments), ...ids(second.appointments), ...ids(third.appointments)], visitIds(11, 9, 8, 7, 10));
    assert.equal(third.nextCursor, null);
    assert.deepEqual(new Set([...first.appointments, ...second.appointments, ...third.appointments].map((row) => row.bookingPath)), new Set(["APPOINTMENT", "SCHEDULE"]));
    assert.deepEqual(ids((await get(`${listPath}&view=HISTORY&date=${date}`)).appointments), visitIds(9, 8, 7, 10));
  });

  await check("booking method, booking source and status scopes remain independent", async () => {
    assert.deepEqual(ids((await get(`${listPath}&view=ACTIVE&bookingPath=APPOINTMENT&source=WALK_IN`)).appointments), visitIds(2, 6));
    assert.deepEqual(ids((await get(`${listPath}&view=ACTIVE&bookingPath=SCHEDULE&source=ONLINE`)).appointments), visitIds(3));
    assert.deepEqual(ids((await get(`${listPath}&view=ACTIVE&status=PENDING`)).appointments), visitIds(1, 6));
    assert.deepEqual((await get(`${listPath}&view=ACTIVE&status=COMPLETED`)).appointments, []);
    assert.deepEqual((await get(`${listPath}&view=HISTORY&status=CONFIRMED`)).appointments, []);
    assert.deepEqual(ids((await get(`${listPath}&view=HISTORY&status=COMPLETED`)).appointments), visitIds(7));
    assert.deepEqual(ids((await get(`${listPath}&view=ACTIVE&patient=list-2`)).appointments), visitIds(2));
    assert.deepEqual((await get(`${listPath}&view=ACTIVE&specialization=Pediatrics`)).appointments, []);
    assert.deepEqual(ids((await get(listPath)).appointments), visitIds(10, 5, 11, 3, 9, 8, 6, 7, 1, 2, 4));
  });

  await check("queue monitor preserves full-session positions before hiding booked appointments", async () => {
    const result = await get(`${queuePath}&doctorId=${queueDoctor.doctor.id}`);
    assert.equal(result.sessions.length, 1);
    const board = result.sessions[0];
    assert.equal(board.id, session.id);
    assert.equal(board.queueDate, date);
    assert.equal(board.status, "OPEN");
    assert.equal(board.currentPatient.id, queueRows[5].queue.id);
    assert.equal(board.currentPatient.appointment.bookingPath, "APPOINTMENT");
    assert.equal(board.currentPatient.queueNumber, null, "Booked consultations must not expose a queue number");
    assert.equal(board.currentPatient.status, "SERVING");
    assert.deepEqual(board.doctor, { id: queueDoctor.doctor.id, name: "Monitor Queue, MD", specialization: "General Medicine", roomNumber: "Room Queue" });
    assert.deepEqual(board.entries.map((row) => row.queueNumber), [1, 2, 3, 4, 5, 8]);
    assert.deepEqual(board.entries.map((row) => row.boardPosition), [3, 4, 5, 6, 7, null]);
    assert.ok(board.entries.every((row) => row.lane === "SCHEDULE" && row.appointment.bookingPath === "SCHEDULE"));
    assert.deepEqual(board.entries.slice(2, 5).map((row) => row.priority), ["APPROVED", "PENDING", "REJECTED"].map((status) => ({ category: "PERSON_WITH_DISABILITY", status })));
    assert.equal(board.entries[0].priority, null);
    assert.deepEqual(board.entries[0].patient, { id: queueRows[0].patientUser.patient.id, name: "Monitor queue-1", contactNumber: "09170000004" });
    assert.deepEqual(board.entries.at(-1).appointment, {
      id: queueRows[7].appointment.id, appointmentDate: date, startTime: "08:00", endTime: "12:00",
      status: "COMPLETED", source: "WALK_IN", bookingPath: "SCHEDULE", reasonForVisit: "Concern for queue-8",
      diagnosis: "Read-only completed queue diagnosis", cancellationReason: null,
    });
  });

  await check("queue sessions filter by date, doctor and specialization without losing empty sessions", async () => {
    assert.deepEqual(new Set(ids((await get(queuePath)).sessions)), new Set([session.id, otherSession.id]));
    assert.deepEqual(ids((await get(`${queuePath}&specialization=General%20Medicine`)).sessions), [session.id]);
    const pediatric = (await get(`${queuePath}&specialization=Pediatrics`)).sessions;
    assert.deepEqual(ids(pediatric), [otherSession.id]);
    assert.equal(pediatric[0].status, "PAUSED");
    assert.deepEqual(pediatric[0].entries, []);
    assert.deepEqual((await get(`${queuePath}&doctorId=${queueDoctor.doctor.id}&specialization=Pediatrics`)).sessions, []);
    assert.equal((await get(`/staff/visit-monitor/queues?date=${nextDate}&doctorId=${queueDoctor.doctor.id}`)).sessions.length, 1);
    assert.deepEqual((await get(`/staff/visit-monitor/queues?date=2098-04-16`)).sessions, []);
  });

  await check("monitoring retains authentication, role and permission gates", async () => {
    await request(queuePath, { expected: 401 });
    await request(`${datesPath}?view=APPOINTMENTS`, { expected: 401 });
    for (const [user, role] of [[visits[0].patientUser, "PATIENT"], [queueDoctor, "DOCTOR"], [secretary, "DOCTOR_SECRETARY"], [admin, "ADMIN"]]) {
      for (const path of [queuePath, `${listPath}&view=ACTIVE`, `${datesPath}?view=APPOINTMENTS`]) {
        await request(path, { token: tokenFor(user, role), expected: 403 });
      }
    }
    const permission = await prisma.permission.findUniqueOrThrow({ where: { code: "OPD_OPERATIONS_ACCESS" } });
    const grant = { roleId_permissionId: { roleId: roles.OPD_STAFF, permissionId: permission.id } };
    await prisma.rolePermission.delete({ where: grant });
    try {
      await request(queuePath, { token: staffToken, expected: 403 });
      await request(`${listPath}&view=ACTIVE`, { token: staffToken, expected: 403 });
      await request(`${datesPath}?view=APPOINTMENTS`, { token: staffToken, expected: 403 });
    } finally {
      await prisma.rolePermission.create({ data: grant.roleId_permissionId });
    }
  });

  await check("staff mutations stay unavailable and denied attempts preserve clinical data", async () => {
    const snapshot = async () => ({
      appointments: await prisma.appointment.findMany({ orderBy: { id: "asc" } }),
      queues: await prisma.queue.findMany({ orderBy: { id: "asc" } }),
      sessions: await prisma.queueSession.findMany({ orderBy: { id: "asc" } }),
      // Denied requests retain failure audits; no successful clinical action may be recorded.
      auditCount: await prisma.auditTrail.count({ where: { outcome: "SUCCESS" } }), notificationCount: await prisma.notification.count(),
    });
    const before = await snapshot();
    const appointmentId = queueRows[0].appointment.id;
    const queueId = queueRows[0].queue.id;
    await request(`/staff/appointments/${appointmentId}`, { token: staffToken, method: "PATCH", body: { status: "CANCELLED" }, expected: 403 });
    for (const [method, path] of [
      ["GET", `/staff/queues?date=${date}`], ["PATCH", `/staff/queues/${queueId}/status`],
      ["PATCH", `/staff/queue-sessions/${session.id}/status`], ["POST", "/staff/queues/auto-assign"],
      ["POST", `/staff/appointments/${appointmentId}/queue`], ["POST", `/staff/appointments/${appointmentId}/call`],
      ["PATCH", `/staff/appointments/${appointmentId}/diagnosis`],
    ]) {
      await request(path, { token: staffToken, method, ...(method === "GET" ? {} : { body: { status: "SERVING" } }), expected: 404 });
    }
    assert.deepEqual(await snapshot(), before);
    await request(`${listPath}&view=UNKNOWN`, { token: staffToken, expected: 400 });
    await request(`${listPath}&bookingPath=ONLINE`, { token: staffToken, expected: 400 });
    await request("/staff/visit-monitor/queues?doctorId=invalid", { token: staffToken, expected: 400 });
    await request("/staff/visit-monitor/queues?date=invalid", { token: staffToken, expected: 400 });
    await request(`${datesPath}?view=UNKNOWN`, { token: staffToken, expected: 400 });
    await request(`${datesPath}?view=APPOINTMENTS&doctorId=invalid`, { token: staffToken, expected: 400 });
  });
  console.log(`${checks} staff visit monitoring checks passed.`);
} finally {
  if (server) {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
  await prisma.$disconnect();
}
