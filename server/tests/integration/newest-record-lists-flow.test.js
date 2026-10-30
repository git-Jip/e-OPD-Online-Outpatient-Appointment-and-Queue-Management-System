import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { env } from "../../src/config/env.js";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { listArchives, listAuditTrails, listManagedUsers } from "../../src/services/adminService.js";
import { listBackups } from "../../src/services/backupService.js";
import { listPriorityRequests, listStaffAppointments, listStaffDoctors, searchPatients } from "../../src/services/staffService.js";
import { listActiveServicePriceRules, listPayments, listSecretaryPaymentHistory, listSecretaryPayments } from "../../src/services/staffOperationsService.js";
import { listPatientPayments } from "../../src/services/paymentService.js";

assert.equal(env.NODE_ENV, "test");
const databaseUrl = new URL(env.DATABASE_URL);
assert.ok(["localhost", "127.0.0.1"].includes(databaseUrl.hostname));
assert.match(databaseUrl.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);

const tag = randomUUID().slice(0, 8);
const prefix = `newest.${tag}.`;
const oldDate = new Date("2026-01-01T00:00:00Z");
const newDate = new Date("2026-02-01T00:00:00Z");
const id = (group, index) => `${tag}-${group.toString().padStart(4, "0")}-4000-8000-${(index + 1).toString().padStart(12, "0")}`;
const stamp = (index) => index < 2 ? oldDate : newDate;
const newestIds = (group) => [3, 2, 1, 0].map((index) => id(group, index));
const ids = (rows) => rows.map((row) => row.id);
let checks = 0;
const check = async (name, action) => { await action(); checks++; console.log(`PASS ${name}`); };

try {
  await ensureSystemRoles();
  const roleIds = Object.fromEntries((await prisma.role.findMany()).map((role) => [role.code, role.id]));
  const account = (role, name, profile) => prisma.user.create({ data: {
    email: `${prefix}${name}@eopd.test`, roleId: roleIds[role], termsAcceptedAt: new Date(), termsVersion: "test", ...profile,
  }, include: { doctor: true } });
  const doctor = await account("DOCTOR", "doctor", { doctor: { create: {
    firstName: "Newest", lastName: "Doctor", licenseNumber: `${tag}-PRC`, contactNumber: `${tag}-DOC`, specialization: "General Medicine",
    createdAt: new Date("2025-01-01"),
  } } });
  const secretary = await account("DOCTOR_SECRETARY", "secretary", { doctorSecretary: { create: {
    firstName: "Newest", lastName: "Secretary", employeeNumber: `${tag}-SEC`, contactNumber: `${tag}-SEC`,
    assignedDoctorId: doctor.doctor.id,
  } } });
  const staff = await account("OPD_STAFF", "staff", { opdStaff: { create: {
    firstName: "Newest", lastName: "Staff", employeeNumber: `${tag}-STAFF`, contactNumber: `${tag}-STAFF`, position: "OPD Staff",
  } } });
  const admin = await account("ADMIN", "admin", {});
  const people = [];
  for (let index = 0; index < 4; index++) {
    people.push(await prisma.user.create({ data: {
      id: id(1, index), email: `${prefix}patient${index}@eopd.test`, roleId: roleIds.PATIENT,
      termsAcceptedAt: new Date(), termsVersion: "test", createdAt: stamp(index),
      patient: { create: { id: id(2, index), firstName: "Ordering", lastName: String.fromCharCode(65 + index),
        contactNumber: `${tag}-PAT-${index}`, dateOfBirth: new Date("1990-01-01"), addressLine: "Fixture", createdAt: stamp(index) } },
    }, include: { patient: true } }));
    await prisma.appointment.create({ data: {
      id: id(3, index), patientId: people[index].patient.id, doctorId: doctor.doctor.id, bookedById: doctor.id,
      appointmentDate: new Date(`2099-01-0${4 - index}`), startTime: "09:00", endTime: "09:30", source: "ONLINE",
      bookingPath: "APPOINTMENT", status: "COMPLETED", completedAt: stamp(index), createdAt: stamp(index),
    } });
    await account("DOCTOR", `doctor${index}`, { doctor: { create: {
      id: id(4, index), firstName: "Ordering", lastName: String.fromCharCode(65 + index),
      licenseNumber: `${tag}-PRC-${index}`, contactNumber: `${tag}-DOC-${index}`, specialization: "General Medicine", createdAt: stamp(index),
    } } });
    await prisma.auditTrail.create({ data: { id: id(5, index), actorUserId: admin.id,
      action: `ORDER_${tag}`, entityType: "TEST", entityId: id(2, index), createdAt: stamp(index) } });
    await prisma.backupRecord.create({ data: { id: id(6, index), fileName: `${prefix}${index}.enc`,
      storagePath: `unused-${index}`, createdById: admin.id, createdAt: stamp(index) } });
    for (const [model, group, extra] of [[prisma.servicePriceRule, 7, {}], [prisma.doctorServicePriceRule, 8, { doctorId: doctor.doctor.id, category: "CONSULTATION" }]]) {
      await model.create({ data: { id: id(group, index), code: `ORDER_${tag}_${index}`, name: String.fromCharCode(65 + index),
        amount: 100, createdById: admin.id, updatedById: admin.id, createdAt: stamp(index), ...extra } });
    }
    await prisma.priorityRequest.create({ data: { id: id(9, index), patientId: people[index].patient.id,
      category: "PERSON_WITH_DISABILITY", requestedAt: stamp(index) } });
    await prisma.archive.create({ data: { id: id(10, index), entityType: "TEST", entityId: id(2, index),
      snapshot: {}, archivedById: admin.id, archivedAt: stamp(index) } });
    await prisma.paymentRecord.create({ data: { id: id(11, index), subtotal: 100, amountDue: 100, status: "UNPAID", method: "CASH",
      isPosted: true, createdAt: stamp(index), medicalRequest: { create: { patientId: people[0].patient.id, doctorId: doctor.doctor.id,
        requestType: "MEDICAL_CERTIFICATE", purpose: "Ordering fixture" } } } });
    await prisma.paymentRecord.create({ data: { id: id(12, index), subtotal: 100, amountDue: 100, amountPaid: 100,
      status: "VERIFIED", method: "CASH", isPosted: true, createdAt: stamp(3 - index), verifiedAt: stamp(index), paidAt: stamp(index),
      medicalRequest: { create: { patientId: people[0].patient.id, doctorId: doctor.doctor.id,
        requestType: "MEDICAL_CERTIFICATE", purpose: "Paid ordering fixture" } } } });
  }

  await check("staff and administrator pages order before pagination and keep equal-time ID ties", async () => {
    let cursor;
    const patientIds = [];
    do {
      const page = await searchPatients(prefix, "ACTIVE", { pageSize: 2, cursor });
      patientIds.push(...ids(page.patients));
      cursor = page.pageInfo.nextCursor;
    } while (cursor);
    assert.deepEqual(patientIds, newestIds(2));
    const managed = await Promise.all([1, 2].map((page) => listManagedUsers({ search: `${prefix}patient`, role: "PATIENT", page, pageSize: 2 })));
    assert.deepEqual(managed.flatMap((page) => ids(page.users)), newestIds(1));
    await prisma.patient.update({ where: { id: id(2, 0) }, data: { lastName: "Zzzz renamed after creation" } });
    assert.deepEqual(ids((await searchPatients(prefix, "ACTIVE", { pageSize: 2 })).patients), newestIds(2).slice(0, 2));
    assert.deepEqual(ids(await searchPatients(prefix)), newestIds(2));
  });

  await check("staff appointments and doctor directories use record creation rather than visit or alphabetical order", async () => {
    const first = await listStaffAppointments({ doctorId: doctor.doctor.id, status: "COMPLETED", limit: 2 });
    const second = await listStaffAppointments({ doctorId: doctor.doctor.id, status: "COMPLETED", limit: 2, cursor: first.nextCursor });
    assert.deepEqual([...ids(first.appointments), ...ids(second.appointments)], newestIds(3));
    const selectedDoctors = (await listStaffDoctors()).filter((row) => newestIds(4).includes(row.id));
    assert.deepEqual(ids(selectedDoctors), newestIds(4));
  });

  await check("audit, backups, and price lists show newer rows first with stable ties", async () => {
    assert.deepEqual(ids(await listAuditTrails({ action: `ORDER_${tag}`, exact: "true", limit: 2 })), newestIds(5).slice(0, 2));
    assert.deepEqual(ids((await listBackups()).filter((row) => newestIds(6).includes(row.id))), newestIds(6));
    for (const [options, group] of [[{}, 7], [{ secretaryUserId: secretary.id }, 8]]) {
      const rows = await listActiveServicePriceRules(options);
      assert.deepEqual(ids(rows.filter((row) => newestIds(group).includes(row.id))), newestIds(group));
    }
  });

  await check("staff, secretary, and patient current payment lists use stable creation order", async () => {
    assert.deepEqual(ids(await listPayments(staff.id, { status: "UNPAID" })), newestIds(11));
    assert.deepEqual(ids(await listSecretaryPayments(secretary.id, { status: "UNPAID" })), newestIds(11));
    const pages = await Promise.all([1, 2].map((page) => listPatientPayments(people[0].id, { page, pageSize: 2, view: "CURRENT" })));
    assert.deepEqual(pages.flatMap((page) => ids(page.payments)), newestIds(11));
    const legacy = await listPatientPayments(people[0].id);
    assert.deepEqual(ids(legacy.filter((row) => newestIds(11).includes(row.id))), newestIds(11));
  });

  await check("paid, priority, and archived history keep newest meaningful event order with ID ties", async () => {
    const secretaryHistory = await Promise.all([1, 2].map((page) => listSecretaryPaymentHistory(secretary.id, { search: "", page, pageSize: 2 })));
    assert.deepEqual(secretaryHistory.flatMap((page) => ids(page.payments)), newestIds(12));
    const patientHistory = await Promise.all([1, 2].map((page) => listPatientPayments(people[0].id, { page, pageSize: 2, view: "HISTORY" })));
    assert.deepEqual(patientHistory.flatMap((page) => ids(page.payments)), newestIds(12));
    assert.deepEqual(ids(await listPriorityRequests({})), newestIds(9));
    const first = await listArchives({ limit: 2 });
    const second = await listArchives({ limit: 2, cursor: first.nextCursor });
    assert.deepEqual([...ids(first.archives), ...ids(second.archives)], newestIds(10));
  });
  console.log(`${checks} newest-record list checks passed.`);
} finally {
  await prisma.$disconnect();
}
