import assert from "node:assert/strict";
import { app } from "../../src/app.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { prisma } from "../../src/config/prisma.js";
import { archiveUser, restoreArchive } from "../../src/services/adminService.js";
import {
  archivePatient,
  restorePatient,
} from "../../src/services/patientArchiveService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import {
  cleanUpFixtures,
  createClient,
  createDirectoryHelpers,
  seedPersonnel,
} from "./support/patient-directory-archive-fixtures.js";

const stamp = Date.now().toString().slice(-8);
const prefix = `dir-atomic-${stamp}`;
const password = "DirectoryAtomic123!";
const emails = {
  doctorEmail: `${prefix}-doctor@eopd.test`,
  staffEmail: `${prefix}-staff@eopd.test`,
  secretaryEmail: `${prefix}-secretary@eopd.test`,
  adminEmail: `${prefix}-admin@eopd.test`,
};
const createdUserIds = [];
let server;
let doctorId;
let otherDoctorId;
let otherDoctorUserId;

async function auditCount(action, entityId) {
  return prisma.auditTrail.count({ where: { action, entityId } });
}

async function snapshotPatientValues(patientId, userId) {
  return {
    user: await prisma.user.findUniqueOrThrow({ where: { id: userId } }),
    patient: await prisma.patient.findUniqueOrThrow({ where: { id: patientId } }),
    appointments: await prisma.appointment.findMany({
      where: { patientId },
      orderBy: { id: "asc" },
    }),
    queues: await prisma.queue.findMany({
      where: { patientId },
      orderBy: { id: "asc" },
    }),
    payments: await prisma.paymentRecord.findMany({
      where: {
        OR: [
          { appointment: { patientId } },
          { medicalRequest: { patientId } },
        ],
      },
      orderBy: { id: "asc" },
    }),
  };
}

async function main() {
  await ensureSystemRoles();
  const seeded = await seedPersonnel({ stamp, password, ...emails });
  createdUserIds.push(...seeded.createdUserIds);
  doctorId = seeded.doctorId;
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));

  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const { request, expectRejection, authHeaders } = createClient(baseUrl, password);
  const { registerWalkIn } = createDirectoryHelpers({
    request,
    doctorId,
    today: getBusinessDateText(),
  });
  const staffHeaders = await authHeaders(emails.staffEmail);
  const secretaryHeaders = await authHeaders(emails.secretaryEmail);
  const staff = await prisma.user.findUniqueOrThrow({
    where: { email: emails.staffEmail },
  });
  const secretary = await prisma.user.findUniqueOrThrow({
    where: { email: emails.secretaryEmail },
  });
  const admin = await prisma.user.findUniqueOrThrow({
    where: { email: emails.adminEmail },
  });
  const goodStaff = { actorUserId: staff.id, ipAddress: "127.0.0.1" };
  const goodAdmin = { actorUserId: admin.id, ipAddress: "127.0.0.1" };
  const badStaff = { ...goodStaff, ipAddress: "x".repeat(46) };
  const badAdmin = { ...goodAdmin, ipAddress: "x".repeat(46) };

  const inScope = await registerWalkIn(
    staffHeaders,
    "Atomic",
    `InScope${stamp}`,
    `0942${stamp}`,
  );
  await prisma.appointment.update({
    where: { id: inScope.appointmentId },
    data: { status: "COMPLETED" },
  });
  const patient = await prisma.patient.findUniqueOrThrow({
    where: { id: inScope.patientId },
  });
  const accountBefore = await prisma.user.findUniqueOrThrow({
    where: { id: patient.userId },
  });

  await assert.rejects(
    archivePatient(badStaff, patient.id, "Audit must fail"),
  );
  assert.equal(
    await prisma.archive.count({
      where: { entityType: "PATIENT", entityId: patient.id, restoredAt: null },
    }),
    0,
    "failed patient archive audit rolls back the archive",
  );
  assert.equal(await auditCount("PATIENT_ARCHIVED", patient.id), 0);
  assert.deepEqual(
    await prisma.user.findUniqueOrThrow({ where: { id: patient.userId } }),
    accountBefore,
    "archive marker does not change account fields",
  );

  await prisma.paymentRecord.create({
    data: {
      appointmentId: inScope.appointmentId,
      subtotal: 100,
      amountDue: 100,
      amountPaid: 0,
      method: "CASH",
      status: "REJECTED",
      isPosted: true,
    },
  });
  const valuesBeforeArchive = await snapshotPatientValues(
    patient.id,
    patient.userId,
  );
  assert.equal(valuesBeforeArchive.appointments.length, 1);
  assert.equal(valuesBeforeArchive.queues.length, 1);
  assert.equal(valuesBeforeArchive.payments.length, 1);
  await archivePatient(goodStaff, patient.id, "Completed visit settled");
  assert.deepEqual(
    await snapshotPatientValues(patient.id, patient.userId),
    valuesBeforeArchive,
    "a committed archive preserves every account, patient, visit, queue, and payment field",
  );
  await assert.rejects(restorePatient(badStaff, patient.id));
  assert.equal(
    await prisma.archive.count({
      where: { entityType: "PATIENT", entityId: patient.id, restoredAt: null },
    }),
    1,
    "failed patient restore audit leaves the archive active",
  );
  assert.equal(await auditCount("PATIENT_RESTORED", patient.id), 0);
  await restorePatient(goodStaff, patient.id);

  await request(`/doctor/patients/${patient.id}/archive`, {
    method: "POST",
    headers: secretaryHeaders,
    body: JSON.stringify({ reason: "Assigned doctor completed the visit" }),
  });
  await request(`/doctor/patients/${patient.id}/restore`, {
    method: "POST",
    headers: secretaryHeaders,
  });

  const outsideScope = await registerWalkIn(
    staffHeaders,
    "Atomic",
    `Outside${stamp}`,
    `0943${stamp}`,
  );
  await prisma.appointment.update({
    where: { id: outsideScope.appointmentId },
    data: { status: "CANCELLED" },
  });
  const doctorRole = await prisma.role.findUniqueOrThrow({
    where: { code: "DOCTOR" },
  });
  const otherDoctor = await prisma.user.create({
    data: {
      email: `other-${prefix}-doctor@eopd.test`,
      roleId: doctorRole.id,
      termsAcceptedAt: new Date(),
      termsVersion: "1.0",
      doctor: {
        create: {
          licenseNumber: `ATOMIC-OTHER-${stamp}`,
          firstName: "Other",
          lastName: "Doctor",
          contactNumber: `0950${stamp}`,
          specialization: "General Medicine",
        },
      },
    },
    include: { doctor: true },
  });
  otherDoctorUserId = otherDoctor.id;
  otherDoctorId = otherDoctor.doctor.id;
  await prisma.appointment.create({
    data: {
      patientId: outsideScope.patientId,
      doctorId: otherDoctorId,
      appointmentDate: new Date(`${getBusinessDateText()}T00:00:00.000Z`),
      startTime: "10:00",
      endTime: "10:30",
      source: "WALK_IN",
      status: "COMPLETED",
      bookedById: staff.id,
    },
  });
  await prisma.paymentRecord.create({
    data: {
      appointmentId: outsideScope.appointmentId,
      subtotal: 100,
      amountDue: 100,
      amountPaid: 0,
      method: "CASH",
      status: "REJECTED",
      isPosted: true,
    },
  });
  const deniedArchive = await expectRejection(
    request(`/doctor/patients/${outsideScope.patientId}/archive`, {
      method: "POST",
      headers: secretaryHeaders,
      body: JSON.stringify({ reason: "Outside this doctor's patients" }),
    }),
  );
  assert.equal(deniedArchive?.status, 404);
  assert.equal(await auditCount("PATIENT_ARCHIVED", outsideScope.patientId), 0);

  await request(`/staff/patients/${outsideScope.patientId}/archive`, {
    method: "POST",
    headers: staffHeaders,
    body: JSON.stringify({ reason: "Rejected bill is not unpaid" }),
  });
  const deniedRestore = await expectRejection(
    request(`/doctor/patients/${outsideScope.patientId}/restore`, {
      method: "POST",
      headers: secretaryHeaders,
    }),
  );
  assert.equal(deniedRestore?.status, 404);
  await request(`/staff/patients/${outsideScope.patientId}/restore`, {
    method: "POST",
    headers: staffHeaders,
  });

  await assert.rejects(
    archiveUser(badAdmin, secretary.id, "Audit must fail"),
  );
  assert.equal(
    (await prisma.user.findUniqueOrThrow({ where: { id: secretary.id } })).status,
    "ACTIVE",
  );
  assert.equal(
    await prisma.archive.count({
      where: { entityType: "USER", entityId: secretary.id },
    }),
    0,
  );
  assert.equal(await auditCount("USER_ARCHIVED", secretary.id), 0);

  const userArchive = await archiveUser(goodAdmin, secretary.id, "Account review");
  await assert.rejects(restoreArchive(badAdmin, userArchive.id));
  assert.equal(
    (await prisma.user.findUniqueOrThrow({ where: { id: secretary.id } })).status,
    "ARCHIVED",
  );
  assert.equal(
    (await prisma.archive.findUniqueOrThrow({ where: { id: userArchive.id } }))
      .restoredAt,
    null,
  );
  assert.equal(await auditCount("USER_RESTORED", secretary.id), 0);
  await restoreArchive(goodAdmin, userArchive.id);

  console.log("Archive audit rollback, secretary scope, and rejected-bill behavior are correct.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (otherDoctorId) {
      await prisma.appointment.deleteMany({
        where: { doctorId: otherDoctorId },
      });
    }
    if (otherDoctorUserId) {
      await prisma.user.delete({ where: { id: otherDoctorUserId } });
    }
    const secretary = await prisma.user.findUnique({
      where: { email: emails.secretaryEmail },
    });
    if (secretary) {
      await prisma.archive.deleteMany({
        where: { entityType: "USER", entityId: secretary.id },
      });
    }
    await cleanUpFixtures({ prefix, createdUserIds, doctorId });
    server?.close();
  });
