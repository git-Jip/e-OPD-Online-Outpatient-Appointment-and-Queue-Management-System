import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { mock } from "node:test";
import pg from "pg";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { updateQueuePriorityInterval } from "../../src/services/queuePrioritySettingsService.js";
import { listDoctorAppointments } from "../../src/services/doctorModuleService.js";
import { assignQueueEntry, getPatientQueues } from "../../src/services/queueService.js";
import { listQueueSessions } from "../../src/services/staffService.js";
import { getSecretaryQueueDisplay } from "../../src/services/queueDisplayService.js";
import { isQueueThirdInLine } from "../../src/services/smsService.js";
import { runSerializableTransaction } from "../../src/common/utils/transaction.js";
import { createClient, seedPersonnel } from "./support/patient-directory-archive-fixtures.js";

assert.equal(process.env.NODE_ENV, "test");
assert.match(new URL(process.env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
const today = "2098-04-14";
const date = text => new Date(`${text}T00:00:00.000Z`);
mock.timers.enable({ apis: ["Date"], now: new Date(`${today}T09:45:00+08:00`) });
let server;
try {
  await ensureSystemRoles();
  const password = "PrioritySettings123!";
  const emails = Object.fromEntries(["doctor", "staff", "secretary", "admin"].map(role => [role, `interval-${role}@eopd.test`]));
  const { doctorId } = await seedPersonnel({ stamp: "interval", password, doctorEmail: emails.doctor,
    staffEmail: emails.staff, secretaryEmail: emails.secretary, adminEmail: emails.admin });
  const users = Object.fromEntries(await Promise.all(Object.entries(emails).map(async ([role, email]) =>
    [role, await prisma.user.findUniqueOrThrow({ where: { email } })])));
  const roles = Object.fromEntries((await prisma.role.findMany()).map(role => [role.code, role.id]));
  const consent = { termsAcceptedAt: new Date(), termsVersion: "1.0" };
  const otherDoctor = await prisma.user.create({ data: {
    ...consent, email: "interval-other-doctor@eopd.test", roleId: roles.DOCTOR,
    doctor: { create: { firstName: "Other", lastName: "Doctor", contactNumber: "09170000001", licenseNumber: "INTERVAL-B", specialization: "General Medicine" } },
  }, include: { doctor: true } });
  const otherSecretary = await prisma.user.create({ data: {
    ...consent, email: "interval-other-secretary@eopd.test", roleId: roles.DOCTOR_SECRETARY,
    doctorSecretary: { create: { firstName: "Other", lastName: "Secretary", contactNumber: "09170000002", employeeNumber: "INTERVAL-B", assignedDoctorId: otherDoctor.doctor.id } },
  } });
  await prisma.doctorSchedule.create({ data: {
    doctorId, dayOfWeek: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][date(today).getUTCDay()],
    startTime: "00:00", endTime: "23:59", effectiveFrom: date(today), bookingMethod: "SCHEDULE", createdById: users.doctor.id,
  } });
  const sessions = {};
  for (const [key, queueDate, status, owner] of [
    ["today", today, "OPEN", doctorId], ["future", "2098-04-15", "OPEN", doctorId],
    ["paused", "2098-04-16", "PAUSED", doctorId], ["past", "2098-04-13", "OPEN", doctorId],
    ["closed", "2098-04-17", "CLOSED", doctorId], ["other", today, "OPEN", otherDoctor.doctor.id],
  ]) sessions[key] = await prisma.queueSession.create({ data: {
    doctorId: owner, queueDate: date(queueDate), status, openedById: users.secretary.id,
    ...(key === "today" ? { lastIssuedNumber: 11, regularCallsSincePriority: 1 } : {}),
  } });
  assert.equal(sessions.today.priorityInterval, 3);
  const rows = [];
  for (let number = 1; number <= 11; number++) {
    const user = await prisma.user.create({ data: { ...consent, email: `interval-patient-${number}@eopd.test`, roleId: roles.PATIENT,
      patient: { create: { firstName: "Test", lastName: `Patient ${number}`, contactNumber: `091700000${String(number).padStart(2, "0")}`, addressLine: "Test address", dateOfBirth: date("1990-01-01") } },
    }, include: { patient: true } });
    const appointment = await prisma.appointment.create({ data: {
      doctorId, patientId: user.patient.id, bookedById: user.id, appointmentDate: date(today), source: "ONLINE",
      bookingPath: number === 11 ? "APPOINTMENT" : "SCHEDULE", status: number === 10 ? "IN_CONSULTATION" : "IN_QUEUE",
      startTime: number === 11 ? "23:00" : "08:00", endTime: "23:59",
    } });
    const queue = await prisma.queue.create({ data: {
      queueSessionId: sessions.today.id, appointmentId: appointment.id, patientId: user.patient.id, queueNumber: number,
      status: number === 10 ? "SERVING" : "WAITING", createdById: users.secretary.id,
      ...([3, 5, 8].includes(number) ? { priorityRequest: { create: { patientId: user.patient.id,
        appointmentId: appointment.id, category: "PERSON_WITH_DISABILITY", status: "APPROVED", verifiedAt: new Date(), verifiedById: users.secretary.id } } } : {}),
    } });
    rows.push({ user, appointment, queue });
  }
  await prisma.queueSession.update({ where: { id: sessions.today.id }, data: { scheduleQueueOrder: rows.slice(0, 9).map(row => row.queue.id) } });
  const queueSnapshot = await prisma.queue.findMany({ orderBy: { id: "asc" } });
  const appointmentSnapshot = await prisma.appointment.findMany({ orderBy: { id: "asc" } });
  server = app.listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  const { request, authHeaders, expectRejection } = createClient(`http://127.0.0.1:${server.address().port}/api`, password);
  const headers = Object.fromEntries(await Promise.all(Object.entries(emails).map(async ([role, email]) => [role, await authHeaders(email)])));
  const patch = (body, auth = headers.secretary) => request("/doctor/queue-priority-settings", { method: "PATCH", headers: auth, body: JSON.stringify(body) });
  for (const role of ["doctor", "staff", "admin"]) {
    assert.equal((await expectRejection(patch({ priorityInterval: 2, expectedPriorityInterval: 3 }, headers[role]))).status, 403);
  }
  for (const priorityInterval of [1, 101, 2.5, "4", null]) {
    assert.equal((await expectRejection(patch({ priorityInterval, expectedPriorityInterval: 3 }))).status, 400);
  }
  assert.equal((await expectRejection(patch({ priorityInterval: 2, expectedPriorityInterval: 3, doctorId: otherDoctor.doctor.id }))).status, 400);
  const changed = await patch({ priorityInterval: 2, expectedPriorityInterval: 3 });
  assert.equal(changed.priorityInterval, 2);
  assert.equal(changed.affectedSessions, 3);
  for (const [key, session] of Object.entries(sessions)) {
    assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: session.id } })).priorityInterval,
      ["today", "future", "paused"].includes(key) ? 2 : 3, key);
  }
  assert.deepEqual(await prisma.queue.findMany({ orderBy: { id: "asc" } }), queueSnapshot, "Tickets, status and active patients must not change.");
  assert.deepEqual(await prisma.appointment.findMany({ orderBy: { id: "asc" } }), appointmentSnapshot, "Booked times and consultation state must not change.");
  const readSession = () => prisma.queueSession.findUniqueOrThrow({ where: { id: sessions.today.id } });
  assert.equal((await readSession()).regularCallsSincePriority, 1);
  async function expectOrder(expected) {
    const board = await listDoctorAppointments(users.secretary.id, { date: today, scope: "ACTIVE" });
    assert.equal(board.priorityInterval, (await readSession()).priorityInterval);
    assert.equal(board.queueSession.priorityInterval, board.priorityInterval);
    const numbers = board.appointments.filter(row => row.queue?.boardPosition)
      .sort((a, b) => a.queue.boardPosition - b.queue.boardPosition).map(row => row.queue.queueNumber);
    assert.deepEqual(numbers, [10, ...expected, 11]);
    const [staff] = await listQueueSessions({ date: today, doctorId });
    assert.deepEqual(staff.entries.filter(row => row.boardPosition).map(row => row.queueNumber), numbers);
    assert.equal((await getPatientQueues(rows[expected[0] - 1].user.id))[0].peopleAhead, 0);
    assert.equal((await getPatientQueues(rows[expected[1] - 1].user.id))[0].peopleAhead, 1);
    assert.equal(await isQueueThirdInLine(prisma, sessions.today.id, rows[expected[1] - 1].queue.id), true);
    assert.deepEqual((await getSecretaryQueueDisplay(users.secretary.id)).nextQueueNumbers, expected.slice(0, 3));
  }
  await expectOrder([3, 1, 5, 2, 8, 4, 6, 7, 9]);
  assert.equal((await patch({ priorityInterval: 2, expectedPriorityInterval: 3 })).affectedSessions, 0, "A retry is idempotent.");
  assert.equal(await prisma.auditTrail.count({ where: { action: "QUEUE_PRIORITY_INTERVAL_UPDATED" } }), 1);
  assert.equal((await expectRejection(patch({ priorityInterval: 4, expectedPriorityInterval: 3 }))).status, 409);
  await expectOrder([3, 1, 5, 2, 8, 4, 6, 7, 9]);
  await patch({ priorityInterval: 4, expectedPriorityInterval: 2 });
  await expectOrder([1, 2, 3, 4, 6, 7, 5, 9, 8]);
  await patch({ priorityInterval: 5, expectedPriorityInterval: 4 });
  await expectOrder([1, 2, 4, 3, 6, 7, 9, 5, 8]);
  const latest = await prisma.auditTrail.findFirstOrThrow({ where: { action: "QUEUE_PRIORITY_INTERVAL_UPDATED", newValues: { path: ["priorityInterval"], equals: 5 } } });
  assert.equal(latest.oldValues.priorityInterval, 4);
  assert.equal(latest.newValues.sessions.length, 3);

  // The same policy reaches newly created sessions, including simultaneous arrivals.
  const appointment = await prisma.appointment.create({ data: { ...rows[0].appointment, id: undefined,
    appointmentDate: date("2098-04-18"), createdAt: undefined, updatedAt: undefined } });
  await Promise.all([
    updateQueuePriorityInterval({ actorUserId: users.secretary.id }, { priorityInterval: 4, expectedPriorityInterval: 5 }),
    runSerializableTransaction(prisma, transaction => assignQueueEntry(transaction, users.secretary.id, appointment, undefined, { notifyPatient: false })),
  ]);
  const newSession = await prisma.queueSession.findUniqueOrThrow({ where: { doctorId_queueDate: { doctorId, queueDate: date("2098-04-18") } } });
  assert.equal(newSession.priorityInterval, 4);
  assert.equal((await prisma.doctor.findUniqueOrThrow({ where: { id: doctorId } })).priorityInterval, 4);

  // Audit failure must roll back policy and every rebuilt session together.
  const beforeFailure = await readSession();
  const originalTransaction = prisma.$transaction.bind(prisma);
  prisma.$transaction = (operation, options) => originalTransaction(transaction => operation(new Proxy(transaction, {
    get(target, key) { return key === "auditTrail" ? { create: async () => { throw new Error("Test audit failure"); } } : Reflect.get(target, key); },
  })), options);
  try {
    await assert.rejects(updateQueuePriorityInterval({ actorUserId: users.secretary.id }, { priorityInterval: 2, expectedPriorityInterval: 4 }), /Test audit failure/);
  } finally { prisma.$transaction = originalTransaction; }
  assert.deepEqual(await readSession(), beforeFailure);
  assert.equal((await prisma.doctor.findUniqueOrThrow({ where: { id: doctorId } })).priorityInterval, 4);
  await updateQueuePriorityInterval({ actorUserId: otherSecretary.id }, { priorityInterval: 5, expectedPriorityInterval: 3 });
  assert.equal((await prisma.doctor.findUniqueOrThrow({ where: { id: doctorId } })).priorityInterval, 4, "A different secretary cannot change this doctor.");
  await prisma.doctorSecretary.update({ where: { userId: otherSecretary.id }, data: { isActive: false } });
  await assert.rejects(updateQueuePriorityInterval({ actorUserId: otherSecretary.id }, { priorityInterval: 2, expectedPriorityInterval: 5 }), /Doctor profile not found/);
  await assert.rejects(prisma.doctor.update({ where: { id: doctorId }, data: { priorityInterval: 1 } }));
  await assert.rejects(prisma.queueSession.update({ where: { id: sessions.today.id }, data: { priorityInterval: 101 } }));
  const migrationUrl = new URL("../../prisma/migrations/20261208130000_configurable_priority_interval/", import.meta.url);
  const migration = await readFile(new URL("migration.sql", migrationUrl), "utf8");
  const rollback = await readFile(new URL("rollback.sql", migrationUrl), "utf8");
  const migrationClient = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await migrationClient.connect();
  try {
    await assert.rejects(migrationClient.query(rollback), /Preserve configured priority intervals/);
    await migrationClient.query("ROLLBACK");
    assert.equal((await prisma.doctor.findUniqueOrThrow({ where: { id: doctorId } })).priorityInterval, 4);
    // Exercise physical downgrade/upgrade only on connection-local temp copies.
    await migrationClient.query('CREATE TEMP TABLE "DoctorProfile" AS SELECT id, "priorityInterval" FROM public."DoctorProfile"');
    await migrationClient.query('CREATE TEMP TABLE "QueueSession" AS SELECT id, "priorityInterval", "scheduleQueueOrder", "regularCallsSincePriority" FROM public."QueueSession"');
    await migrationClient.query('UPDATE pg_temp."DoctorProfile" SET "priorityInterval" = 3');
    await migrationClient.query('UPDATE pg_temp."QueueSession" SET "priorityInterval" = 3');
    const before = (await migrationClient.query('SELECT id, "scheduleQueueOrder", "regularCallsSincePriority" FROM pg_temp."QueueSession" ORDER BY id')).rows;
    await migrationClient.query(rollback);
    await migrationClient.query(migration);
    const after = (await migrationClient.query('SELECT id, "scheduleQueueOrder", "regularCallsSincePriority" FROM pg_temp."QueueSession" ORDER BY id')).rows;
    assert.deepEqual(after, before, "Downgrade/upgrade preserves saved queue positions and consumed turns.");
    assert.ok((await migrationClient.query('SELECT "priorityInterval" FROM pg_temp."QueueSession"')).rows.every(row => row.priorityInterval === 3));
  } finally { await migrationClient.end(); }
  console.log("Priority settings: scope, validation, atomic reorder, history, defaults, concurrency, audit rollback, migration rollback and all queue readers passed.");
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  mock.timers.reset();
  await prisma.$disconnect();
}
