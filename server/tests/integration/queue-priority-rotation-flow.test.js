import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { mock } from "node:test";
import pg from "pg";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import {
  listDoctorAppointments,
  listSecretaryPriorityRequests,
  recordDoctorAppointmentDiagnosis,
  updateSecretaryQueueEntryStatus,
  updateSecretaryQueueSessionStatus,
  verifySecretaryPriorityRequest,
} from "../../src/services/doctorModuleService.js";
import { getPatientQueues } from "../../src/services/queueService.js";
import { listQueueSessions, registerWalkIn, updateQueueEntryStatus, verifyPriorityRequest } from "../../src/services/staffService.js";
import { isQueueThirdInLine } from "../../src/services/smsService.js";

// This test is deliberately limited to the disposable-database runner.
assert.match(new URL(process.env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);
const dateText = "2098-04-14";
const date = new Date(`${dateText}T00:00:00.000Z`);
mock.timers.enable({ apis: ["Date"], now: new Date(`${dateText}T09:45:00+08:00`) });
const consent = { termsAcceptedAt: new Date(), termsVersion: "1.0" };

try {
  await ensureSystemRoles();
  const roles = Object.fromEntries((await prisma.role.findMany()).map(role => [role.code, role.id]));
  const doctorUser = await prisma.user.create({ data: {
    ...consent, email: "rotation-doctor@eopd.test", roleId: roles.DOCTOR,
    doctor: { create: { firstName: "Rotation", lastName: "Doctor", contactNumber: "09170000001", licenseNumber: "ROTATION", specialization: "General Medicine" } },
  }, include: { doctor: true } });
  const doctor = doctorUser.doctor;
  const secretary = await prisma.user.create({ data: {
    ...consent, email: "rotation-secretary@eopd.test", roleId: roles.DOCTOR_SECRETARY,
    doctorSecretary: { create: { firstName: "Rotation", lastName: "Secretary", employeeNumber: "ROTATION-SEC", contactNumber: "09170000002", assignedDoctorId: doctor.id } },
  } });
  const staff = await prisma.user.create({ data: {
    ...consent, email: "rotation-staff@eopd.test", roleId: roles.OPD_STAFF,
    opdStaff: { create: { firstName: "Rotation", lastName: "Staff", employeeNumber: "ROTATION-STAFF", contactNumber: "09170000003", position: "OPD Staff" } },
  } });
  await prisma.doctorSchedule.create({ data: {
    doctorId: doctor.id, dayOfWeek: "MONDAY", startTime: "00:00", endTime: "23:59",
    effectiveFrom: date, bookingMethod: "SCHEDULE", createdById: doctorUser.id,
  } });
  // Use the fixture date's actual weekday, independent of the host clock.
  await prisma.doctorSchedule.updateMany({ where: { doctorId: doctor.id }, data: {
    dayOfWeek: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][date.getUTCDay()],
  } });
  const session = await prisma.queueSession.create({ data: {
    doctorId: doctor.id, queueDate: date, openedById: secretary.id, lastIssuedNumber: 9,
  } });
  const nextDaySession = await prisma.queueSession.create({ data: {
    doctorId: doctor.id, queueDate: new Date("2098-04-15T00:00:00.000Z"), openedById: secretary.id,
  } });
  const rows = [];
  for (let number = 1; number <= 9; number++) {
    const user = await prisma.user.create({ data: {
      ...consent, email: `rotation-patient-${number}@eopd.test`, roleId: roles.PATIENT,
      patient: { create: { firstName: "Test", lastName: `Patient ${number}`, contactNumber: `0917000001${number}`, addressLine: "Test address", dateOfBirth: new Date("1990-01-01") } },
    }, include: { patient: true } });
    const appointment = await prisma.appointment.create({ data: {
      doctorId: doctor.id, patientId: user.patient.id, bookedById: user.id, appointmentDate: date,
      source: "ONLINE", bookingPath: number === 9 ? "APPOINTMENT" : "SCHEDULE", status: "IN_QUEUE",
      startTime: number === 9 ? "23:00" : "08:00", endTime: "23:59",
    } });
    const claimStatus = [3, 5, 6].includes(number) ? "PENDING" : number === 4 ? "REJECTED" : null;
    const queue = await prisma.queue.create({ data: {
      queueSessionId: session.id, appointmentId: appointment.id, patientId: user.patient.id,
      queueNumber: number, createdById: secretary.id,
      ...(claimStatus ? { priorityRequest: { create: {
        patientId: user.patient.id, appointmentId: appointment.id, category: "PERSON_WITH_DISABILITY", status: claimStatus,
        ...(claimStatus === "APPROVED" ? { verifiedAt: new Date(), verifiedById: secretary.id } : {}),
      } } } : {}),
    } });
    rows.push({ user, appointment, queue });
  }
  await prisma.queueSession.update({ where: { id: session.id }, data: { scheduleQueueOrder: rows.slice(0, 8).map(row => row.queue.id) } });
  for (const number of [5, 6]) {
    const claim = await prisma.priorityRequest.findUniqueOrThrow({ where: { queueEntryId: rows[number - 1].queue.id } });
    await verifySecretaryPriorityRequest(secretary.id, claim.id, { status: "APPROVED" });
  }
  const rotation = async () => (await prisma.queueSession.findUniqueOrThrow({ where: { id: session.id } })).regularCallsSincePriority;
  const call = number => updateSecretaryQueueEntryStatus(secretary.id, rows[number - 1].queue.id, "CALLED");
  const finish = async number => {
    const row = rows[number - 1];
    await updateSecretaryQueueEntryStatus(secretary.id, row.queue.id, "SERVING");
    await recordDoctorAppointmentDiagnosis(doctorUser.id, row.appointment.id, {
      diagnosis: "Test diagnosis", finishConsultation: true,
    });
  };
  async function expectOrder(expected) {
    const board = await listDoctorAppointments(secretary.id, { date: dateText, scope: "ACTIVE" });
    const numbers = board.appointments.filter(row => row.queue?.boardPosition)
      .sort((a, b) => a.queue.boardPosition - b.queue.boardPosition).map(row => row.queue.queueNumber);
    assert.deepEqual(numbers, expected, "The active-only secretary/doctor worklist must retain the rotation.");
    const [staffBoard] = await listQueueSessions({ date: dateText, doctorId: doctor.id });
    assert.deepEqual(staffBoard.entries.filter(row => row.boardPosition).map(row => row.queueNumber), expected);
    const waiting = expected.filter(number => number !== 9);
    const patientQueues = await getPatientQueues(rows[waiting[0] - 1].user.id);
    assert.equal(patientQueues[0].peopleAhead, 0, "The patient's position must match the worklist.");
    assert.equal(await isQueueThirdInLine(prisma, session.id, rows[expected[2] - 1].queue.id), true);
  }

  assert.equal(await rotation(), 0);
  await expectOrder([1, 2, 5, 3, 4, 6, 7, 8, 9]);
  await call(1);
  assert.equal(await rotation(), 1);
  await assert.rejects(call(1), /cannot change/);
  assert.equal(await rotation(), 1, "Repeated/failed calls must not advance the rotation.");
  await finish(1);
  assert.equal(await rotation(), 1, "Serving and completion must not count another turn.");
  await expectOrder([2, 5, 3, 4, 6, 7, 8, 9]);

  // Exercise the legacy staff call path too; failure after the session update
  // must roll back both status and rotation, with no external SMS delivery.
  const originalTransaction = prisma.$transaction.bind(prisma);
  prisma.$transaction = (operation, options) => originalTransaction(transaction => operation(new Proxy(transaction, {
    get(target, key) {
      if (key === "notification") return { create: async () => { throw new Error("Test notification failure"); } };
      return Reflect.get(target, key);
    },
  })), options);
  try {
    await assert.rejects(updateQueueEntryStatus(staff.id, rows[1].queue.id, "CALLED"), /Test notification failure/);
  } finally { prisma.$transaction = originalTransaction; }
  assert.equal(await rotation(), 1);
  assert.equal((await prisma.queue.findUniqueOrThrow({ where: { id: rows[1].queue.id } })).status, "WAITING");
  await updateQueueEntryStatus(staff.id, rows[1].queue.id, "CALLED");
  assert.equal(await rotation(), 2);
  await assert.rejects(call(5), /Finish the current patient/);
  assert.equal(await rotation(), 2);
  await finish(2);
  for (let refresh = 0; refresh < 3; refresh++) await expectOrder([5, 3, 4, 6, 7, 8, 9]);
  await updateSecretaryQueueSessionStatus(secretary.id, session.id, "PAUSED");
  await assert.rejects(call(5), /Resume the queue session/);
  await updateSecretaryQueueSessionStatus(secretary.id, session.id, "OPEN");
  assert.equal(await rotation(), 2, "Pause/resume must preserve a due priority turn.");

  await call(9);
  await finish(9);
  assert.equal(await rotation(), 2, "Booked appointments must not consume schedule-lane turns.");
  await call(5);
  assert.equal(await rotation(), 0, "Calling an approved priority patient starts the next cycle.");
  await finish(5);
  await call(3);
  assert.equal(await rotation(), 1, "Pending priority counts as a regular turn.");
  await finish(3);
  await call(4);
  assert.equal(await rotation(), 2, "Rejected priority counts as a regular turn.");
  await finish(4);
  await expectOrder([6, 7, 8]);
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: nextDaySession.id } })).regularCallsSincePriority, 0);
  await call(6);
  await updateSecretaryQueueEntryStatus(secretary.id, rows[5].queue.id, "SKIPPED");
  assert.equal(await rotation(), 0, "Skipping an already-called priority must not undo its turn.");
  await updateSecretaryQueueEntryStatus(secretary.id, rows[6].queue.id, "SKIPPED");
  assert.equal(await rotation(), 0, "Skipping an uncalled entry must not consume a turn.");

  // Counter arrivals without a selected priority append normally. Add legacy
  // pending claims explicitly to exercise deferred secretary review and races.
  const forwardDate = "2098-04-15";
  mock.timers.setTime(new Date(`${forwardDate}T09:45:00+08:00`).getTime());
  await prisma.doctorSchedule.create({ data: {
    doctorId: doctor.id,
    dayOfWeek: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][new Date(`${forwardDate}T00:00:00Z`).getUTCDay()],
    startTime: "00:00", endTime: "23:59", effectiveFrom: new Date(`${forwardDate}T00:00:00Z`),
    bookingMethod: "SCHEDULE", createdById: doctorUser.id,
  } });
  const forwardRows = [];
  async function registerForward(number) {
    const registration = await registerWalkIn(staff.id, {
      doctorId: doctor.id, existingPatientId: rows[number - 1].user.patient.id,
      appointmentDate: forwardDate, bookingPath: "SCHEDULE",
      checkupConcern: "Test concern",
    });
    assert.equal(registration.queueNumber, number);
    const queue = await prisma.queue.findUniqueOrThrow({ where: { appointmentId: registration.appointmentId }, include: { priorityRequest: true } });
    assert.equal(queue.status, "WAITING");
    assert.equal(queue.priorityRequest, null);
    queue.priorityRequest = await prisma.priorityRequest.create({ data: {
      patientId: rows[number - 1].user.patient.id, appointmentId: registration.appointmentId,
      queueEntryId: queue.id, category: "PERSON_WITH_DISABILITY",
    } });
    assert.equal(queue.priorityRequest.status, "PENDING");
    forwardRows.push({ queue, appointmentId: registration.appointmentId, user: rows[number - 1].user });
  }
  async function expectForwardOrder(expected) {
    const board = await listDoctorAppointments(secretary.id, { date: forwardDate, scope: "ACTIVE" });
    const actual = board.appointments.filter(row => row.queue?.boardPosition)
      .sort((a, b) => a.queue.boardPosition - b.queue.boardPosition).map(row => row.queue.queueNumber);
    assert.deepEqual(actual, expected);
    const [staffBoard] = await listQueueSessions({ date: forwardDate, doctorId: doctor.id });
    assert.deepEqual(staffBoard.entries.filter(row => row.boardPosition).map(row => row.queueNumber), expected);
    for (let index = 0; index < expected.length; index++) {
      const number = expected[index];
      const [patientQueue] = await getPatientQueues(forwardRows[number - 1].user.id);
      assert.equal(patientQueue.queueNumber, number);
      assert.equal(patientQueue.peopleAhead, index);
    }
    if (expected.length >= 3) assert.equal(await isQueueThirdInLine(prisma, nextDaySession.id, forwardRows[expected[2] - 1].queue.id), true);
  }
  const approveForward = number => verifySecretaryPriorityRequest(secretary.id, forwardRows[number - 1].queue.priorityRequest.id, { status: "APPROVED" });
  for (let number = 1; number <= 8; number++) await registerForward(number);
  const pendingWalkIns = await listSecretaryPriorityRequests(secretary.id, { status: "PENDING" });
  assert.deepEqual(new Set(pendingWalkIns.map(request => request.id)), new Set(forwardRows.map(row => row.queue.priorityRequest.id)), "Legacy pending claims must remain visible to the assigned doctor's secretary.");
  await expectForwardOrder([1, 2, 3, 4, 5, 6, 7, 8]);
  // Simultaneous near-front approvals must preserve both positions.
  await Promise.all([approveForward(2), approveForward(3)]);
  await expectForwardOrder([1, 2, 3, 4, 5, 6, 7, 8]);
  const beforeFailedApproval = (await prisma.queueSession.findUniqueOrThrow({ where: { id: nextDaySession.id } })).scheduleQueueOrder;
  prisma.$transaction = (operation, options) => originalTransaction(transaction => operation(new Proxy(transaction, {
    get(target, key) {
      if (key === "notification") return { create: async () => { throw new Error("Test approval notification failure"); } };
      return Reflect.get(target, key);
    },
  })), options);
  try { await assert.rejects(approveForward(8), /Test approval notification failure/); }
  finally { prisma.$transaction = originalTransaction; }
  assert.equal((await prisma.priorityRequest.findUniqueOrThrow({ where: { id: forwardRows[7].queue.priorityRequest.id } })).status, "PENDING");
  assert.deepEqual((await prisma.queueSession.findUniqueOrThrow({ where: { id: nextDaySession.id } })).scheduleQueueOrder, beforeFailedApproval);

  // Approval and a new arrival may race: neither may overwrite the other's
  // committed placement. The new, still-pending patient remains at the back.
  await Promise.all([approveForward(8), registerForward(9)]);
  for (let refresh = 0; refresh < 3; refresh++) await expectForwardOrder([1, 2, 3, 4, 5, 8, 6, 7, 9]);
  await assert.rejects(approveForward(8), /already been reviewed/);
  await verifySecretaryPriorityRequest(secretary.id, forwardRows[6].queue.priorityRequest.id, { status: "REJECTED", verificationNote: "Not verified" });
  await expectForwardOrder([1, 2, 3, 4, 5, 8, 6, 7, 9]);

  const callForward = number => updateSecretaryQueueEntryStatus(secretary.id, forwardRows[number - 1].queue.id, "CALLED");
  const finishForward = async number => {
    await updateSecretaryQueueEntryStatus(secretary.id, forwardRows[number - 1].queue.id, "SERVING");
    await recordDoctorAppointmentDiagnosis(doctorUser.id, forwardRows[number - 1].appointmentId, { diagnosis: "Test diagnosis", finishConsultation: true });
  };
  await callForward(1);
  const counterBeforeLateApproval = (await prisma.queueSession.findUniqueOrThrow({ where: { id: nextDaySession.id } })).regularCallsSincePriority;
  await approveForward(1);
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: nextDaySession.id } })).regularCallsSincePriority, counterBeforeLateApproval);
  await finishForward(1);
  await expectForwardOrder([2, 3, 4, 5, 8, 6, 7, 9]);
  for (const number of [2, 3]) { await callForward(number); await finishForward(number); }
  await expectForwardOrder([4, 5, 8, 6, 7, 9]);
  const cancelled = forwardRows[5];
  await assert.rejects(updateSecretaryQueueEntryStatus(secretary.id, cancelled.queue.id, "CANCELLED", { reason: "  " }), /Enter a cancellation reason/);
  await updateSecretaryQueueEntryStatus(secretary.id, cancelled.queue.id, "CANCELLED", { reason: "  Clinic staffing changed.  " });
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: cancelled.appointmentId } })).cancellationReason, "Clinic staffing changed.");
  const cancellationNotice = await prisma.notification.findFirst({ where: {
    queueEntryId: cancelled.queue.id, channel: "IN_APP", message: { contains: "Reason: Clinic staffing changed." },
  } });
  assert.ok(cancellationNotice);
  await updateSecretaryQueueEntryStatus(secretary.id, forwardRows[6].queue.id, "SKIPPED");
  await expectForwardOrder([4, 5, 8, 9]);
  for (const number of [4, 5]) { await callForward(number); await finishForward(number); }
  await expectForwardOrder([8, 9]);
  // The compatibility approval writer must use the same saved order too.
  const beforeCompatibilityApproval = (await prisma.queueSession.findUniqueOrThrow({ where: { id: nextDaySession.id } })).regularCallsSincePriority;
  await verifyPriorityRequest(staff.id, forwardRows[8].queue.priorityRequest.id, { status: "APPROVED" });
  await expectForwardOrder([8, 9]);
  await assert.rejects(verifyPriorityRequest(staff.id, forwardRows[8].queue.priorityRequest.id, { status: "APPROVED" }), /already been reviewed/);
  assert.equal((await prisma.queueSession.findUniqueOrThrow({ where: { id: nextDaySession.id } })).regularCallsSincePriority, beforeCompatibilityApproval);

  // Verify backfill against temporary shadow tables; no application rows or
  // real schema are changed by this check of the migration's existing-data path.
  const migrationClient = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await migrationClient.connect();
  try {
    await migrationClient.query(`
      CREATE TEMP TABLE "QueueSession" (id text PRIMARY KEY);
      CREATE TEMP TABLE "Appointment" (id text PRIMARY KEY, "bookingPath" text);
      CREATE TEMP TABLE "PriorityRequest" ("queueEntryId" text, status text, "verifiedAt" timestamp);
      CREATE TEMP TABLE "QueueEntry" (id text PRIMARY KEY, "queueSessionId" text, "appointmentId" text, "calledAt" timestamp, "serviceStartedAt" timestamp, "completedAt" timestamp);
      INSERT INTO "QueueSession" VALUES ('empty'), ('due'), ('reset'), ('one'), ('ignored'), ('late');
      INSERT INTO "Appointment" VALUES ('booked', 'APPOINTMENT');
      INSERT INTO "QueueEntry" VALUES
        ('d1', 'due', NULL, '2098-04-14 08:00', NULL, NULL),
        ('d2', 'due', NULL, '2098-04-14 08:10', NULL, NULL),
        ('p1', 'reset', NULL, '2098-04-14 08:00', NULL, NULL),
        ('p2', 'one', NULL, '2098-04-14 08:00', NULL, NULL),
        ('r1', 'one', NULL, '2098-04-14 08:10', NULL, NULL),
        ('b1', 'ignored', 'booked', '2098-04-14 08:00', NULL, NULL),
        ('u1', 'ignored', NULL, NULL, NULL, NULL),
        ('l1', 'late', NULL, '2098-04-14 08:00', NULL, NULL);
      INSERT INTO "PriorityRequest" VALUES
        ('p1', 'APPROVED', '2098-04-14 07:00'),
        ('p2', 'APPROVED', '2098-04-14 07:00'),
        ('l1', 'APPROVED', '2098-04-14 09:00');
    `);
    await migrationClient.query(await readFile(new URL("../../prisma/migrations/20261031020000_persistQueuePriorityRotation/migration.sql", import.meta.url), "utf8"));
    const result = await migrationClient.query('SELECT id, "regularCallsSincePriority" FROM "QueueSession"');
    assert.deepEqual(Object.fromEntries(result.rows.map(row => [row.id, row.regularCallsSincePriority])), {
      empty: 0, due: 2, reset: 0, one: 1, ignored: 0, late: 1,
    });
  } finally { await migrationClient.end(); }
  const orderMigrationClient = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await orderMigrationClient.connect();
  try {
    await orderMigrationClient.query(`
      CREATE TEMP TABLE "QueueSession" AS SELECT id, "regularCallsSincePriority" FROM public."QueueSession" WHERE id = '${session.id}'::uuid;
      CREATE TEMP TABLE "QueueEntry" AS SELECT * FROM public."QueueEntry" WHERE "queueSessionId" = '${session.id}'::uuid;
      CREATE TEMP TABLE "Appointment" AS SELECT * FROM public."Appointment";
      CREATE TEMP TABLE "PriorityRequest" AS SELECT * FROM public."PriorityRequest";
      UPDATE pg_temp."QueueEntry" SET status = 'WAITING';
    `);
    for (const [regularCalls, expected] of [
      [0, [1, 2, 5, 3, 4, 6, 7, 8]],
      [1, [1, 5, 2, 3, 6, 4, 7, 8]],
      [2, [5, 1, 2, 6, 3, 4, 7, 8]],
    ]) {
      await orderMigrationClient.query('UPDATE pg_temp."QueueSession" SET "regularCallsSincePriority" = $1', [regularCalls]);
      await orderMigrationClient.query(await readFile(new URL("../../prisma/migrations/20261101010000_anchorPriorityQueueOrder/migration.sql", import.meta.url), "utf8"));
      const { rows: migrated } = await orderMigrationClient.query('SELECT "scheduleQueueOrder" FROM pg_temp."QueueSession"');
      assert.deepEqual(migrated[0].scheduleQueueOrder, expected.map(number => rows[number - 1].queue.id));
      await orderMigrationClient.query('ALTER TABLE pg_temp."QueueSession" DROP COLUMN "scheduleQueueOrder"');
    }
  } finally { await orderMigrationClient.end(); }
  console.log("Priority rotation persists through calls, refreshes, completion, pause/resume and failures; all queue readers agree and migration backfill preserves existing turns.");
} finally {
  mock.timers.reset();
  await prisma.$disconnect();
}
