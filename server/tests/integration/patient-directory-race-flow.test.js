import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import { checkInAppointmentToQueue } from "../../src/services/appointmentCheckInService.js";
import { archivePatient, restorePatient } from "../../src/services/patientArchiveService.js";
import { assignQueueEntry } from "../../src/services/queueService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { cleanUpFixtures, seedPersonnel } from "./support/patient-directory-archive-fixtures.js";

const stamp = `${Date.now().toString().slice(-8)}${randomInt(100).toString().padStart(2, "0")}`;
const prefix = `dir-race-${stamp}`;
const today = new Date(`${getBusinessDateText()}T00:00:00.000Z`);
const createdUserIds = [];
let doctorId;
let staffId;
let patientRoleId;
let nextPatient = 0;

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

async function waitFor(predicate, description) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function archiveWaitingForPatientLock() {
  const rows = await prisma.$queryRaw`
    SELECT count(*)::integer AS count FROM pg_stat_activity
    WHERE pid <> pg_backend_pid() AND wait_event_type = 'Lock'
      AND query LIKE '%FROM "User"%' AND query LIKE '%FOR UPDATE%'
  `;
  return rows[0].count > 0;
}

async function patientLockHeld(userId) {
  try {
    await prisma.$queryRaw`
      SELECT "id" FROM "User" WHERE "id" = ${userId}::uuid FOR UPDATE NOWAIT
    `;
    return false;
  } catch (error) {
    if (/could not obtain lock|55P03/i.test(String(error))) return true;
    throw error;
  }
}

async function createFixture(kind) {
  const index = ++nextPatient;
  const user = await prisma.user.create({
    data: {
      email: `${prefix}-${index}@eopd.test`,
      roleId: patientRoleId,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "Race",
          lastName: `Patient${index}`,
          contactNumber: `0960${stamp}${index}`,
          addressLine: "Balayan",
          dateOfBirth: new Date("1975-05-05T00:00:00.000Z"),
        },
      },
    },
    include: { patient: true },
  });
  createdUserIds.push(user.id);
  const appointment = kind === "walk-in" ? null : await prisma.appointment.create({
    data: {
      patientId: user.patient.id,
      doctorId,
      appointmentDate: today,
      startTime: "10:00",
      endTime: "10:30",
      source: "ONLINE",
      bookingPath: "SCHEDULE",
      status: kind === "bill" ? "COMPLETED" : "CONFIRMED",
      bookedById: user.id,
      confirmedAt: new Date(),
    },
  });
  const payment = kind === "bill" ? await prisma.paymentRecord.create({
    data: {
      appointmentId: appointment.id,
      subtotal: 250,
      amountDue: 250,
      method: "CASH",
      status: "UNPAID",
      isPosted: false,
    },
  }) : null;
  return { patientId: user.patient.id, userId: user.id, appointment, payment };
}

async function writeActiveWork(transaction, fixture, kind) {
  if (kind === "check-in") {
    await checkInAppointmentToQueue(transaction, staffId, fixture.appointment);
  } else if (kind === "queue") {
    await assignQueueEntry(transaction, staffId, fixture.appointment, null);
  } else if (kind === "walk-in") {
    const appointment = await transaction.appointment.create({
      data: {
        patientId: fixture.patientId,
        doctorId,
        appointmentDate: today,
        startTime: "10:30",
        endTime: "11:00",
        source: "WALK_IN",
        status: "CHECKED_IN",
        bookedById: staffId,
        checkedInAt: new Date(),
      },
    });
    await assignQueueEntry(transaction, staffId, appointment, null);
  } else {
    await transaction.paymentRecord.update({
      where: { id: fixture.payment.id },
      data: { isPosted: true, status: "UNPAID" },
    });
  }
}

async function activeWorkExists(fixture) {
  const [visits, bills] = await Promise.all([
    prisma.appointment.count({
      where: {
        patientId: fixture.patientId,
        appointmentDate: today,
        status: { in: ["CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"] },
      },
    }),
    prisma.paymentRecord.count({
      where: {
        appointment: { patientId: fixture.patientId },
        isPosted: true,
        status: "UNPAID",
      },
    }),
  ]);
  return visits + bills > 0;
}

async function assertState(fixture, kind, expectedRestored) {
  const archive = await prisma.archive.findUnique({
    where: { entityType_entityId: { entityType: "PATIENT", entityId: fixture.patientId } },
  });
  const audits = await prisma.auditTrail.findMany({
    where: {
      entityType: "PATIENT",
      entityId: fixture.patientId,
      action: { in: ["PATIENT_ARCHIVED", "PATIENT_RESTORED"] },
    },
  });
  assert.equal(await activeWorkExists(fixture), true, `${kind}: active work committed`);
  if (expectedRestored) {
    assert.ok(archive?.restoredAt, `${kind}: patient was automatically restored`);
    assert.equal(audits.filter((audit) => audit.action === "PATIENT_ARCHIVED").length, 1);
    const restored = audits.filter((audit) => audit.action === "PATIENT_RESTORED");
    assert.equal(restored.length, 1, `${kind}: exactly one restore audit`);
    assert.equal(restored[0].newValues.automatic, true);
  } else {
    assert.equal(archive, null, `${kind}: failed archive left no marker`);
    assert.equal(audits.length, 0, `${kind}: failed archive left no audit`);
  }
}

async function activityWins(kind) {
  const fixture = await createFixture(kind);
  const locked = deferred();
  const release = deferred();
  const activity = prisma.$transaction(async (transaction) => {
    await restorePatient({ actorUserId: staffId }, fixture.patientId, {
      automatic: true,
      database: transaction,
      missingIsError: false,
    });
    locked.resolve();
    await release.promise;
    await writeActiveWork(transaction, fixture, kind);
  }, { timeout: 15000 });
  await locked.promise;
  const archiving = archivePatient({ actorUserId: staffId }, fixture.patientId, "Racing activity");
  try {
    await waitFor(archiveWaitingForPatientLock, `${kind} archive to wait for patient`);
  } finally {
    release.resolve();
  }
  await activity;
  await assert.rejects(archiving, (error) => {
    assert.equal(error.statusCode ?? error.status, 409);
    assert.equal(error.details?.code, kind === "bill"
      ? "PATIENT_ARCHIVE_UNPAID_BILL" : "PATIENT_ARCHIVE_ACTIVE_VISIT");
    return true;
  });
  await assertState(fixture, kind, false);
}

async function archiveWins(kind) {
  const fixture = await createFixture(kind);
  const archiveRow = await prisma.archive.create({
    data: {
      entityType: "PATIENT",
      entityId: fixture.patientId,
      snapshot: {},
      reason: "Prior restored marker",
      archivedById: staffId,
      restoredById: staffId,
      restoredAt: new Date(),
    },
  });
  const locked = deferred();
  const release = deferred();
  const blocker = prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw`
      SELECT "id" FROM "ArchiveRecord" WHERE "id" = ${archiveRow.id}::uuid FOR UPDATE
    `;
    locked.resolve();
    await release.promise;
  }, { timeout: 15000 });
  await locked.promise;
  const archiving = archivePatient({ actorUserId: staffId }, fixture.patientId, "Archive wins");
  try {
    await waitFor(() => patientLockHeld(fixture.userId), `${kind} archive patient lock`);
    const activity = prisma.$transaction(async (transaction) => {
      await restorePatient({ actorUserId: staffId }, fixture.patientId, {
        automatic: true,
        database: transaction,
        missingIsError: false,
      });
      await writeActiveWork(transaction, fixture, kind);
    }, { timeout: 15000 });
    release.resolve();
    await blocker;
    await archiving;
    await activity;
  } finally {
    release.resolve();
  }
  await assertState(fixture, kind, true);
}

async function main() {
  await ensureSystemRoles();
  patientRoleId = (await prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } })).id;
  const seeded = await seedPersonnel({
    stamp,
    password: "DirectoryRace123!",
    doctorEmail: `${prefix}-doctor@eopd.test`,
    staffEmail: `${prefix}-staff@eopd.test`,
    secretaryEmail: `${prefix}-secretary@eopd.test`,
    adminEmail: `${prefix}-admin@eopd.test`,
  });
  doctorId = seeded.doctorId;
  createdUserIds.push(...seeded.createdUserIds);
  staffId = (await prisma.user.findUniqueOrThrow({
    where: { email: `${prefix}-staff@eopd.test` },
  })).id;
  for (const kind of ["check-in", "queue", "walk-in", "bill"]) {
    await activityWins(kind);
    await archiveWins(kind);
  }
  console.log("Archive races preserve active visits and posted bills in both commit orders.");
}

main()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(async () => {
    await cleanUpFixtures({ prefix, createdUserIds, doctorId });
  });
