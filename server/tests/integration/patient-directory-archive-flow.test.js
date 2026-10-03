import assert from "node:assert/strict";
import { app } from "../../src/app.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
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
const prefix = `dir-archive-${stamp}`;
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
let expectRejection;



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

  ({ request, expectRejection, authHeaders } = createClient(baseUrl, password));
  ({ registerWalkIn, staffPatientIds } = createDirectoryHelpers({
    request,
    doctorId,
    today,
  }));
  const staffHeaders = await authHeaders(staffEmail);
  const doctorHeaders = await authHeaders(doctorEmail);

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


  // 1. A patient with a finished visit: the ordinary case for archiving.
  const settled = await registerWalkIn(
    staffHeaders,
    "Settled",
    `Patient${stamp}`,
    `0941${stamp}`,
  );
  const settledPatientId = settled.patientId;
  assert.ok(settledPatientId, "walk-in must return the patient id");

  await prisma.appointment.updateMany({
    where: { patientId: settledPatientId },
    data: { status: "COMPLETED" },
  });

  /* A positive control before anything is archived. Without it, the
     post-archive `!some(...)` checks below pass against an empty array and
     would keep passing if listDoctorPatients were broken to always return
     []. That is exactly how it read before this was added. */
  const { patients: doctorBefore } = await request("/doctor/patients", {
    headers: doctorHeaders,
  });
  assert.ok(
    doctorBefore.some((patient) => patient.id === settledPatientId),
    "the doctor directory lists the patient before archiving",
  );

  const beforeArchive = await staffPatientIds(staffHeaders);
  assert.ok(
    beforeArchive.some((patient) => patient.id === settledPatientId),
    "the patient is listed before archiving",
  );

  // 2. A reason is required (AC9).
  const emptyReason = await expectRejection(
    request(`/staff/patients/${settledPatientId}/archive`, {
      method: "POST",
      headers: staffHeaders,
      body: JSON.stringify({ reason: "   " }),
    }),
  );
  assert.equal(emptyReason?.status, 400, "a blank reason is refused");
  assert.equal(
    await prisma.archive.count({
      where: { entityType: "PATIENT", entityId: settledPatientId },
    }),
    0,
    "a refused archive writes nothing",
  );

  // 3. Archive it (AC1).
  const countBills = () =>
    prisma.paymentRecord.count({
      where: {
        OR: [
          { appointment: { patientId: settledPatientId } },
          { medicalRequest: { patientId: settledPatientId } },
        ],
      },
    });

  const beforeSnapshot = await prisma.patient.findUniqueOrThrow({
    where: { id: settledPatientId },
    include: { user: true, appointments: true, queues: true },
  });
  const billsBefore = await countBills();

  await request(`/staff/patients/${settledPatientId}/archive`, {
    method: "POST",
    headers: staffHeaders,
    body: JSON.stringify({ reason: "Duplicate of an older record." }),
  });

  const afterSnapshot = await prisma.patient.findUniqueOrThrow({
    where: { id: settledPatientId },
    include: { user: true, appointments: true, queues: true },
  });
  assert.equal(
    afterSnapshot.user.status,
    beforeSnapshot.user.status,
    "the account status is untouched",
  );
  assert.equal(
    afterSnapshot.user.deletedAt,
    beforeSnapshot.user.deletedAt,
    "the account is not soft-deleted",
  );
  assert.equal(
    afterSnapshot.appointments.length,
    beforeSnapshot.appointments.length,
    "appointments are untouched",
  );
  // AC1 names queue entries and payment records too; asserted, not inspected.
  assert.equal(
    afterSnapshot.queues.length,
    beforeSnapshot.queues.length,
    "queue entries are untouched",
  );
  assert.equal(
    await countBills(),
    billsBefore,
    "payment records are untouched",
  );

  // 4. Gone from both directories (AC2).
  const staffDefault = await staffPatientIds(staffHeaders);
  assert.ok(
    !staffDefault.some((patient) => patient.id === settledPatientId),
    "archived patient is hidden from the OPD staff directory",
  );

  const { patients: doctorDefault } = await request("/doctor/patients", {
    headers: doctorHeaders,
  });
  assert.ok(
    !doctorDefault.some((patient) => patient.id === settledPatientId),
    "archived patient is hidden from the doctor directory",
  );
  assert.ok(
    doctorBefore.length > doctorDefault.length,
    "the doctor directory actually shrank; the check is not vacuous",
  );

  // 5. Reachable under the archived view, with reason, actor and date.
  const archivedView = await staffPatientIds(staffHeaders, "ARCHIVED");
  const archivedRow = archivedView.find(
    (patient) => patient.id === settledPatientId,
  );
  assert.ok(archivedRow, "archived patient appears under view=ARCHIVED");
  assert.equal(archivedRow.archive.reason, "Duplicate of an older record.");
  assert.ok(archivedRow.archive.archivedAt, "the archive carries a date");
  assert.equal(
    archivedRow.archive.archivedByName,
    "Front Desk",
    "the archive names who did it",
  );

  // 6. Audited (AC12).
  const archiveAudit = await prisma.auditTrail.findFirst({
    where: { action: "PATIENT_ARCHIVED", entityId: settledPatientId },
  });
  assert.ok(archiveAudit, "archiving is audited");
  assert.equal(archiveAudit.newValues.reason, "Duplicate of an older record.");

  // 7. Archiving twice is refused.
  const twice = await expectRejection(
    request(`/staff/patients/${settledPatientId}/archive`, {
      method: "POST",
      headers: staffHeaders,
      body: JSON.stringify({ reason: "Again." }),
    }),
  );
  assert.equal(twice?.status, 409, "an archived patient cannot be archived again");

  // 8. Restore puts it back in both directories (AC4).
  await request(`/staff/patients/${settledPatientId}/restore`, {
    method: "POST",
    headers: staffHeaders,
  });

  const restored = await staffPatientIds(staffHeaders);
  assert.ok(
    restored.some((patient) => patient.id === settledPatientId),
    "restored patient returns to the OPD staff directory",
  );
  const restoreAudit = await prisma.auditTrail.findFirst({
    where: { action: "PATIENT_RESTORED", entityId: settledPatientId },
  });
  assert.ok(restoreAudit, "restoring is audited");
  assert.equal(
    restoreAudit.newValues.automatic,
    false,
    "a manual restore is not marked automatic",
  );

  // 9. A patient mid-visit cannot be archived (AC7). The walk-in leaves the
  //    appointment CHECKED_IN, which is exactly the blocking state.
  const midVisit = await registerWalkIn(
    staffHeaders,
    "Waiting",
    `Patient${stamp}`,
    `0942${stamp}`,
  );
  const midVisitPatientId = midVisit.patientId;

  const blockedByVisit = await expectRejection(
    request(`/staff/patients/${midVisitPatientId}/archive`, {
      method: "POST",
      headers: staffHeaders,
      body: JSON.stringify({ reason: "Tidying the list." }),
    }),
  );
  assert.equal(blockedByVisit?.status, 409, "an active visit blocks archiving");
  assert.equal(
    blockedByVisit?.details?.code,
    "PATIENT_ARCHIVE_ACTIVE_VISIT",
    "the conflict is structured so the client can explain it",
  );

  // 10. A posted unpaid bill blocks archiving (AC8).
  const billed = await registerWalkIn(
    staffHeaders,
    "Owing",
    `Patient${stamp}`,
    `0943${stamp}`,
  );
  const billedPatientId = billed.patientId;
  const billedAppointment = await prisma.appointment.findFirstOrThrow({
    where: { patientId: billedPatientId },
  });
  await prisma.appointment.update({
    where: { id: billedAppointment.id },
    data: { status: "COMPLETED" },
  });
  await prisma.paymentRecord.create({
    data: {
      appointmentId: billedAppointment.id,
      subtotal: 500,
      amountDue: 500,
      amountPaid: 0,
      method: "CASH",
      status: "UNPAID",
      isPosted: true,
    },
  });

  const blockedByBill = await expectRejection(
    request(`/staff/patients/${billedPatientId}/archive`, {
      method: "POST",
      headers: staffHeaders,
      body: JSON.stringify({ reason: "Tidying the list." }),
    }),
  );
  assert.equal(blockedByBill?.status, 409, "an unpaid bill blocks archiving");
  assert.equal(
    blockedByBill?.details?.code,
    "PATIENT_ARCHIVE_UNPAID_BILL",
    "the unpaid-bill conflict is structured too",
  );

  // 11. A doctor cannot archive, even on the router they share with the
  //     secretary (AC5).
  const doctorRefused = await expectRejection(
    request(`/doctor/patients/${settledPatientId}/archive`, {
      method: "POST",
      headers: doctorHeaders,
      body: JSON.stringify({ reason: "Should not work." }),
    }),
  );
  assert.equal(doctorRefused?.status, 403, "a doctor is refused");
  assert.equal(
    await prisma.archive.count({
      where: {
        entityType: "PATIENT",
        entityId: settledPatientId,
        restoredAt: null,
      },
    }),
    0,
    "the refused request archived nothing",
  );

  // 14. The doctor secretary half of D4/D5. The fixture existed from the
  //     start and was never signed in, so both /doctor routes had no
  //     successful-path coverage at all.
  const secretaryHeaders = await authHeaders(secretaryEmail);
  await prisma.appointment.updateMany({
    where: { patientId: settledPatientId },
    data: { status: "COMPLETED" },
  });
  await request(`/doctor/patients/${settledPatientId}/archive`, {
    method: "POST",
    headers: secretaryHeaders,
    body: JSON.stringify({ reason: "Archived by the secretary." }),
  });
  const afterSecretaryArchive = await staffPatientIds(staffHeaders);
  assert.ok(
    !afterSecretaryArchive.some((patient) => patient.id === settledPatientId),
    "a secretary archive hides the patient from the OPD staff directory too",
  );
  await request(`/doctor/patients/${settledPatientId}/restore`, {
    method: "POST",
    headers: secretaryHeaders,
  });
  assert.ok(
    (await staffPatientIds(staffHeaders)).some(
      (patient) => patient.id === settledPatientId,
    ),
    "a secretary restore returns the patient",
  );

  /* 14b. The doctor-side archived view. The staff serializer was covered",
          but doctorModuleService has its own, and nothing had ever called
          it -- so AC3 had no coverage on this half at all. */
  await request(`/staff/patients/${settledPatientId}/archive`, {
    method: "POST",
    headers: staffHeaders,
    body: JSON.stringify({ reason: "Checking the doctor archived view." }),
  });
  const { patients: doctorArchived } = await request(
    "/doctor/patients?view=ARCHIVED",
    { headers: doctorHeaders },
  );
  const doctorArchivedRow = doctorArchived.find(
    (patient) => patient.id === settledPatientId,
  );
  assert.ok(doctorArchivedRow, "the doctor archived view lists the patient");
  assert.equal(
    doctorArchivedRow.archive.reason,
    "Checking the doctor archived view.",
    "and carries the reason, from the doctor-side serializer",
  );
  assert.ok(
    doctorArchivedRow.archive.archivedByName,
    "and the name of who archived them",
  );
  await request(`/staff/patients/${settledPatientId}/restore`, {
    method: "POST",
    headers: staffHeaders,
  });

  // 18. Search must honour the archived state too, not just the full list.
  await request(`/staff/patients/${settledPatientId}/archive`, {
    method: "POST",
    headers: staffHeaders,
    body: JSON.stringify({ reason: "Checking the search path." }),
  });
  const searched = await request(
    `/staff/patients?search=${encodeURIComponent(`Patient${stamp}`)}`,
    { headers: staffHeaders },
  );
  assert.ok(
    !searched.patients.some((patient) => patient.id === settledPatientId),
    "an archived patient is excluded from search results too",
  );
  await request(`/staff/patients/${settledPatientId}/restore`, {
    method: "POST",
    headers: staffHeaders,
  });


  console.log(
    "Patient directory archiving, guards, permissions, directory filtering, and auditing are correct.",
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
