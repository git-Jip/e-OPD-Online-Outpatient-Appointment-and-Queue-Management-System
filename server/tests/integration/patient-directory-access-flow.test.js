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
const prefix = `dir-access-${stamp}`;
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
  ({ registerWalkIn } = createDirectoryHelpers({
    request,
    doctorId,
    today,
  }));
  const staffHeaders = await authHeaders(staffEmail);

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


  /* This suite owns one patient. It is only ever used as the target of calls
     that must be refused, so it stays unarchived throughout. */
  const settled = await registerWalkIn(
    staffHeaders,
    "Guarded",
    `Patient${stamp}`,
    `0961${stamp}`,
  );
  const settledPatientId = settled.patientId;
  await prisma.appointment.updateMany({
    where: { patientId: settledPatientId },
    data: { status: "COMPLETED" },
  });
  const midVisit = await registerWalkIn(
    staffHeaders,
    "Waiting",
    `Patient${stamp}`,
    `0962${stamp}`,
  );
  const midVisitPatientId = midVisit.patientId;

  // 15. AC5 proper: the role is right, the permission is missing. The doctor
  //     test above is stopped by the role guard one middleware earlier, so it
  //     never exercised authorizePermission at all.
  const staffRoleRow = await prisma.role.findUniqueOrThrow({
    where: { code: "OPD_STAFF" },
  });
  const archivePermission = await prisma.permission.findUniqueOrThrow({
    where: { code: "ARCHIVE_PATIENT_DIRECTORY" },
  });
  // RolePermission is keyed by (roleId, permissionId); it has no id column.
  const grantKey = {
    roleId_permissionId: {
      roleId: staffRoleRow.id,
      permissionId: archivePermission.id,
    },
  };
  const grant = await prisma.rolePermission.findUniqueOrThrow({
    where: grantKey,
  });
  try {
    await prisma.rolePermission.delete({ where: grantKey });
    const withoutPermission = await expectRejection(
      request(`/staff/patients/${settledPatientId}/archive`, {
        method: "POST",
        headers: staffHeaders,
        body: JSON.stringify({ reason: "Should be refused." }),
      }),
    );
    assert.equal(
      withoutPermission?.status,
      403,
      "the right role without the permission is refused",
    );

    // The restore route carries its own guard; exercise it too.
    const restoreWithoutPermission = await expectRejection(
      request(`/staff/patients/${settledPatientId}/restore`, {
        method: "POST",
        headers: staffHeaders,
      }),
    );
    assert.equal(
      restoreWithoutPermission?.status,
      403,
      "the restore route refuses the same caller",
    );
    /* Active rows only. This patient has been archived and restored earlier in
       the suite, so a restored row is expected to exist; what must not exist
       is a live one. */
    assert.equal(
      await prisma.archive.count({
        where: {
          entityType: "PATIENT",
          entityId: settledPatientId,
          restoredAt: null,
        },
      }),
      0,
      "neither refused call left the patient archived",
    );
  } finally {
    /* Always put it back, or every later suite inherits a broken role.
       Upsert rather than create so a failure before the delete cannot turn
       the cleanup itself into a second error. */
    await prisma.rolePermission.upsert({
      where: grantKey,
      update: {},
      create: {
        roleId: grant.roleId,
        permissionId: grant.permissionId,
        grantedById: grant.grantedById,
      },
    });
  }

  // 16. A refused archive must leave no trace.
  const auditsBefore = await prisma.auditTrail.count({
    where: { action: "PATIENT_ARCHIVED", entityId: midVisitPatientId },
  });
  await expectRejection(
    request(`/staff/patients/${midVisitPatientId}/archive`, {
      method: "POST",
      headers: staffHeaders,
      body: JSON.stringify({ reason: "Still refused." }),
    }),
  );
  assert.equal(
    await prisma.auditTrail.count({
      where: { action: "PATIENT_ARCHIVED", entityId: midVisitPatientId },
    }),
    auditsBefore,
    "a refused archive writes no audit row",
  );

  // 17. An unauthenticated caller gets nowhere.
  const anonymous = await expectRejection(
    request(`/staff/patients/${settledPatientId}/archive`, {
      method: "POST",
      body: JSON.stringify({ reason: "No token." }),
    }),
  );
  assert.equal(anonymous?.status, 401, "an unauthenticated caller is refused");


  console.log(
    "Patient directory access control - permission, refusal and anonymous callers - is correct.",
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
