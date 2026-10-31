import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { app } from "../../src/app.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import { checkInAppointmentToQueue } from "../../src/services/appointmentCheckInService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import {
  cleanUpFixtures,
  createClient,
  createDirectoryHelpers,
  seedPersonnel,
} from "./support/patient-directory-archive-fixtures.js";

/* Archiving hides a patient from the directories and changes nothing else.
   What this suite is really guarding is the "nothing else": a tidy-up action on
   a list must never be able to touch a record, an account, or a bill. */

const stamp = Date.now().toString().slice(-8);
const password = "DirectoryArchive123!";
const prefix = `dir-restore-${stamp}`;
const staffEmail = `${prefix}-staff@eopd.test`;
const secretaryEmail = `${prefix}-secretary@eopd.test`;
const doctorEmail = `${prefix}-doctor@eopd.test`;
const adminEmail = `${prefix}-admin@eopd.test`;

const today = getBusinessDateText();

let server;
let baseUrl;
let doctorId;
const createdUserIds = [];
// Assigned in main() once app.listen(0) has picked a port.
let request;
let authHeaders;
let registerWalkIn;
let staffPatientIds;



async function main() {
  await ensureSystemRoles();

  const { createdUserIds: seeded, doctorId: seededDoctorId } =
    await seedPersonnel({
      stamp,
      password,
      doctorEmail,
      staffEmail,
      secretaryEmail,
      adminEmail,
    });
  createdUserIds.push(...seeded);
  doctorId = seededDoctorId;

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  ({ request, authHeaders } = createClient(baseUrl, password));
  ({ registerWalkIn, staffPatientIds } = createDirectoryHelpers({
    request,
    doctorId,
    today,
  }));
  const staffHeaders = await authHeaders(staffEmail);
  const doctorHeaders = await authHeaders(doctorEmail);
  const secretaryHeaders = await authHeaders(secretaryEmail);

  // The permission has to exist and reach both roles after ensureSystemRoles().
  for (const roleCode of ["OPD_STAFF", "DOCTOR_SECRETARY"]) {
    const granted = await prisma.rolePermission.findFirst({
      where: {
        role: { code: roleCode },
        permission: { code: "ARCHIVE_PATIENT_DIRECTORY" },
      },
    });
    assert.ok(granted, `${roleCode} must hold ARCHIVE_PATIENT_DIRECTORY`);
  }

  const doctorGranted = await prisma.rolePermission.findFirst({
    where: {
      role: { code: "DOCTOR" },
      permission: { code: "ARCHIVE_PATIENT_DIRECTORY" },
    },
  });
  assert.equal(doctorGranted, null, "a doctor must not hold the permission");


  /* This suite owns its own patient. The archive-flow suite proves the basic
     archive and hide; everything here is about the ways a patient comes back. */
  const settled = await registerWalkIn(
    staffHeaders,
    "Returning",
    `Patient${stamp}`,
    `0951${stamp}`,
  );
  const settledPatientId = settled.patientId;

  // 12. A return visit un-archives automatically (AC10). The patient is
  //     archived while settled, then walks in again.
  await prisma.appointment.updateMany({
    where: { patientId: settledPatientId },
    data: { status: "COMPLETED" },
  });
  await request(`/staff/patients/${settledPatientId}/archive`, {
    method: "POST",
    headers: staffHeaders,
    body: JSON.stringify({ reason: "Archived before a return visit." }),
  });
  const hiddenAgain = await staffPatientIds(staffHeaders);
  assert.ok(
    !hiddenAgain.some((patient) => patient.id === settledPatientId),
    "the patient is archived again before the return visit",
  );

  await request("/staff/walk-ins", {
    method: "POST",
    headers: staffHeaders,
    body: JSON.stringify({
      doctorId,
      existingPatientId: settledPatientId,
      appointmentDate: today,
      startTime: "11:00",
      endTime: "11:30",
    }),
  });

  const backAgain = await staffPatientIds(staffHeaders);
  assert.ok(
    backAgain.some((patient) => patient.id === settledPatientId),
    "a walk-in restores the archived patient automatically",
  );
  const autoRestore = await prisma.auditTrail.findFirst({
    where: { action: "PATIENT_RESTORED", entityId: settledPatientId },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(
    autoRestore.newValues.automatic,
    true,
    "an automatic restore is marked as such",
  );
  assert.equal(
    await prisma.auditTrail.count({
      where: { action: "PATIENT_RESTORED", entityId: settledPatientId },
    }),
    1,
    "a return walk-in writes exactly one restore audit",
  );

  // 13. An administrator can restore a patient archive from the Archives
  //     page instead of being told it does not exist (AC13).
  await prisma.appointment.updateMany({
    where: { patientId: settledPatientId },
    data: { status: "COMPLETED" },
  });
  await request(`/staff/patients/${settledPatientId}/archive`, {
    method: "POST",
    headers: staffHeaders,
    body: JSON.stringify({ reason: "For the administrator restore." }),
  });
  /* The id comes from the API the administrator actually uses, not from
     Prisma. Reading it straight from the table is what let this pass while
     listArchives() filtered patient rows out and the page could never show
     one. */
  const adminHeaders = await authHeaders(adminEmail);
  const { archives } = await request("/admin/archives", {
    headers: adminHeaders,
  });
  const patientArchive = archives.find(
    (archive) =>
      archive.entityType === "PATIENT" &&
      archive.entityId === settledPatientId &&
      !archive.restoredAt,
  );
  assert.ok(
    patientArchive,
    "the patient archive is listed on the administrator Archives page",
  );
  // The row must be renderable: the page reads the snapshot, not the Patient.
  assert.ok(
    patientArchive.snapshot?.name,
    "the listed archive carries a patient name for the page to show",
  );
  assert.ok(
    patientArchive.reason,
    "the listed archive carries the reason it was archived",
  );
  await request(`/admin/archives/${patientArchive.id}/restore`, {
    method: "PATCH",
    headers: adminHeaders,
  });
  const afterAdminRestore = await staffPatientIds(staffHeaders);
  assert.ok(
    afterAdminRestore.some((patient) => patient.id === settledPatientId),
    "an administrator restore returns the patient to the directory",
  );
  const { patients: doctorAfterAdminRestore } = await request(
    "/doctor/patients",
    { headers: doctorHeaders },
  );
  assert.ok(
    doctorAfterAdminRestore.some((patient) => patient.id === settledPatientId),
    "and to the doctor directory as well -- AC4 says both endpoints",
  );
  /* The administrator page restores a patient through the patient service, so
     it must record a patient restore, not a user one. */
  const adminRestoreAudit = await prisma.auditTrail.findFirst({
    where: { action: "PATIENT_RESTORED", entityId: settledPatientId },
    orderBy: { createdAt: "desc" },
  });
  assert.ok(adminRestoreAudit, "the administrator restore is audited");
  assert.equal(
    adminRestoreAudit.newValues.automatic,
    false,
    "an administrator restore is not marked automatic",
  );
  assert.equal(
    await prisma.auditTrail.count({
      where: { action: "USER_RESTORED", entityId: settledPatientId },
    }),
    0,
    "and is not recorded as a user-account restore",
  );

  /* 19. The self-booking half of the automatic restore. Plan 2 called this
         line its riskiest and it had no coverage at all.

         A fresh patient account, not one of the walk-ins: a SCHEDULE booking
         must be for the clinic day itself, and every walk-in patient already
         holds a visit today, which the booking rules refuse for reasons that
         have nothing to do with archiving. */
  const bookerRole = await prisma.role.findUniqueOrThrow({
    where: { code: "PATIENT" },
  });
  const bookerUser = await prisma.user.create({
    data: {
      email: `${prefix}-booker@eopd.test`,
      passwordHash: await hash(password, 4),
      roleId: bookerRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      patient: {
        create: {
          firstName: "Booker",
          lastName: `Patient${stamp}`,
          contactNumber: `0944${stamp}`,
          addressLine: "Poblacion, Balayan, Batangas",
          dateOfBirth: new Date("1980-01-01T00:00:00.000Z"),
        },
      },
    },
    include: { patient: true },
  });
  createdUserIds.push(bookerUser.id);
  const bookerPatientId = bookerUser.patient.id;

  const dayNames = [
    "SUNDAY",
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
  ];
  const scheduleDoctor = await prisma.doctor.findUniqueOrThrow({
    where: { id: doctorId },
    select: { userId: true },
  });
  await prisma.doctorSchedule.create({
    data: {
      doctorId,
      createdById: scheduleDoctor.userId,
      dayOfWeek: dayNames[new Date(`${today}T00:00:00.000Z`).getUTCDay()],
      /* Spans the whole day so a slot is still ahead of the clock whenever
         this suite happens to run. A narrow afternoon window passes its own
         slots and the booking is refused for a reason unrelated to this test. */
      startTime: "00:00",
      endTime: "23:30",
      patientBookingOpensAt: "00:00",
      slotDurationMinutes: 30,
      maxPatients: 20,
      effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
    },
  });

  await request(`/staff/patients/${bookerPatientId}/archive`, {
    method: "POST",
    headers: staffHeaders,
    body: JSON.stringify({ reason: "Archived before self-booking." }),
  });
  assert.ok(
    !(await staffPatientIds(staffHeaders)).some(
      (patient) => patient.id === bookerPatientId,
    ),
    "the booker is archived before booking",
  );

  const bookerHeaders = await authHeaders(`${prefix}-booker@eopd.test`);
  await request("/patient/appointments", {
    method: "POST",
    headers: bookerHeaders,
    body: JSON.stringify({
      doctorId,
      appointmentDate: today,
      bookingPath: "SCHEDULE",
      reasonForVisit: "Follow-up consultation",
    }),
  });

  assert.ok(
    (await staffPatientIds(staffHeaders)).some(
      (patient) => patient.id === bookerPatientId,
    ),
    "booking restores the archived patient automatically",
  );
  const selfBookingRestore = await prisma.auditTrail.findFirst({
    where: { action: "PATIENT_RESTORED", entityId: bookerPatientId },
    orderBy: { createdAt: "desc" },
  });
  assert.ok(selfBookingRestore, "the self-booking restore is audited");
  assert.equal(
    selfBookingRestore.newValues.automatic,
    true,
    "a self-booking restore is marked automatic",
  );
  /* Exactly one. The booking transaction is retried up to three times, so a
     restore that is not idempotent would show up here as duplicates. */
  assert.equal(
    await prisma.auditTrail.count({
      where: { action: "PATIENT_RESTORED", entityId: bookerPatientId },
    }),
    1,
    "the booking restored the patient exactly once",
  );
  const bookerArchive = await prisma.archive.findFirstOrThrow({
    where: { entityType: "PATIENT", entityId: bookerPatientId },
  });
  assert.ok(bookerArchive.restoredAt, "restoredAt is set");
  assert.ok(bookerArchive.restoredById, "and records who restored it");

  const checkInFixture = await registerWalkIn(
    staffHeaders,
    "Checking",
    `In${stamp}`,
    `0958${stamp}`,
  );
  await prisma.appointment.update({
    where: { id: checkInFixture.appointmentId },
    data: { status: "COMPLETED" },
  });
  const checkInPatient = await prisma.patient.findUniqueOrThrow({
    where: { id: checkInFixture.patientId },
  });
  const confirmedVisit = await prisma.appointment.create({
    data: {
      patientId: checkInPatient.id,
      doctorId,
      appointmentDate: new Date(`${today}T00:00:00.000Z`),
      startTime: "17:10",
      endTime: "17:40",
      source: "ONLINE",
      bookingPath: "SCHEDULE",
      status: "CONFIRMED",
      bookedById: checkInPatient.userId,
      confirmedAt: new Date(),
    },
  });
  await request(`/staff/patients/${checkInPatient.id}/archive`, {
    method: "POST",
    headers: staffHeaders,
    body: JSON.stringify({ reason: "Archived before confirmed visit check-in." }),
  });
  const restoresBeforeCheckIn = await prisma.auditTrail.count({
    where: { action: "PATIENT_RESTORED", entityId: checkInPatient.id },
  });
  await assert.rejects(
    prisma.$transaction((transaction) =>
      checkInAppointmentToQueue(transaction, randomUUID(), confirmedVisit),
    ),
    "a failed restore audit rejects check-in",
  );
  assert.equal(
    (await prisma.appointment.findUniqueOrThrow({
      where: { id: confirmedVisit.id },
    })).status,
    "CONFIRMED",
  );
  assert.equal(
    (await prisma.archive.findFirstOrThrow({
      where: { entityType: "PATIENT", entityId: checkInPatient.id },
    })).restoredAt,
    null,
    "failed restore audit leaves the patient archived",
  );
  await assert.rejects(request(`/staff/appointments/${confirmedVisit.id}`, {
    method: "PATCH", headers: staffHeaders,
    body: JSON.stringify({ status: "CHECKED_IN" }),
  }), /403: OPD staff can only view appointments/);
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: confirmedVisit.id } })).status, "CONFIRMED");
  await request(`/doctor/appointments/${confirmedVisit.id}/queue`, {
    method: "POST",
    headers: secretaryHeaders,
  });
  const checkedIn = await prisma.appointment.findUniqueOrThrow({
    where: { id: confirmedVisit.id },
  });
  assert.equal(checkedIn.status, "IN_QUEUE");
  assert.ok(
    (await prisma.archive.findFirstOrThrow({
      where: { entityType: "PATIENT", entityId: checkInPatient.id },
    })).restoredAt,
    "check-in restores the archived patient",
  );
  assert.equal(
    await prisma.auditTrail.count({
      where: { action: "PATIENT_RESTORED", entityId: checkInPatient.id },
    }),
    restoresBeforeCheckIn + 1,
    "check-in writes exactly one automatic restore audit",
  );

  console.log(
    "Patient directory restore paths - return visit, self-booking, secretary and administrator - are correct.",
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await cleanUpFixtures({ prefix, createdUserIds, doctorId });
    server?.close();
  });
