import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { prisma } from "../../src/config/prisma.js";
import { getBusinessDateText } from "../../src/common/utils/date.js";
import { completeAccountPairing } from "../../src/services/patientAccountConnectionService.js";
import { archivePatient, restorePatient } from "../../src/services/patientArchiveService.js";
import { getDoctorAppointmentPatient, listDoctorPatients, searchWalkInPatients } from "../../src/services/doctorModuleService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { registerWalkIn, searchPatients } from "../../src/services/staffService.js";
import { seedPersonnel } from "./support/patient-directory-archive-fixtures.js";

const suffix = randomUUID();
const today = getBusinessDateText();
const tomorrow = getBusinessDateText(new Date(Date.now() + 86400000));
const search = "Consolidation";
const date = value => new Date(`${value}T00:00:00.000Z`);
const ids = rows => rows.map(row => row.id).sort();

async function personnel(label) {
  const result = await seedPersonnel({
    stamp: `${Date.now()}${label}`, password: "DirectoryFixture123!",
    doctorEmail: `${label}-doctor-${suffix}@eopd.test`, staffEmail: `${label}-staff-${suffix}@eopd.test`,
    secretaryEmail: `${label}-secretary-${suffix}@eopd.test`, adminEmail: `${label}-admin-${suffix}@eopd.test`,
  });
  return { doctorId: result.doctorId, doctorUserId: result.createdUserIds[0], staffId: result.createdUserIds[1], secretaryId: result.createdUserIds[2] };
}

async function patient(lastName, { shell = false, contactNumber, createdAt }) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: "PATIENT" } });
  const authId = `directory_${lastName}_${suffix}`;
  return prisma.user.create({ data: {
    roleId: role.id, email: `${lastName}-${suffix}@eopd.test`,
    firebaseUid: shell ? null : `supabase:${authId}`, accountOrigin: shell ? "STAFF_REGISTERED" : "SELF_SIGNUP",
    emailVerifiedAt: shell ? null : new Date(), termsAcceptedAt: new Date(), termsVersion: "1.0",
    patient: { create: {
      firstName: search, lastName, contactNumber, contactNumberNormalized: contactNumber.slice(-10),
      addressLine: "Private patient address", dateOfBirth: date("1990-01-01"), createdAt: new Date(createdAt),
      ...(shell ? { hospitalPatientNumber: "EXISTING-HOSPITAL-NUMBER" } : {}),
    } },
  }, include: { patient: true } });
}

async function visit(patientId, doctorId, bookedById, appointmentDate, diagnosis, overrides = {}) {
  return prisma.appointment.create({ data: {
    patientId, doctorId, bookedById, appointmentDate: date(appointmentDate), startTime: "08:00", endTime: "08:30",
    source: "WALK_IN", bookingPath: "SCHEDULE", status: "COMPLETED", diagnosis, ...overrides,
  } });
}

async function rejectsWithCode(promise, code) {
  await assert.rejects(promise, error => error.statusCode === 409 && error.details?.code === code);
}

try {
  const [database] = await prisma.$queryRaw`SELECT current_database() AS name`;
  assert.match(database.name, /^eopd_fixture_[a-f0-9]{16}_test$/, "Use the disposable integration runner only.");
  await ensureSystemRoles();
  const clinic = await personnel("first");
  const otherClinic = await personnel("second");
  const online = await patient("Online", { contactNumber: "09987654321", createdAt: "2026-09-01T00:00:00Z" });
  const counter = await patient("Counter", { shell: true, contactNumber: "09123456789", createdAt: "2026-09-03T00:00:00Z" });
  const separate = await patient("Separate", { contactNumber: "09234567890", createdAt: "2026-09-02T00:00:00Z" });
  await prisma.patient.update({ where: { id: separate.patient.id }, data: { lastName: online.patient.lastName } });
  const oldVisit = await visit(counter.patient.id, clinic.doctorId, clinic.staffId, "2026-09-10", "Linked clinic diagnosis");
  const privateVisit = await visit(online.patient.id, otherClinic.doctorId, clinic.staffId, "2026-09-11", "Other clinic private diagnosis");
  const latestVisit = await visit(counter.patient.id, clinic.doctorId, clinic.staffId, "2026-09-12", "Latest linked diagnosis");
  const clinicalIdsBefore = await prisma.appointment.findMany({ select: { id: true, patientId: true }, orderBy: { id: "asc" } });
  const expectedSeparate = [online.patient.id, counter.patient.id, separate.patient.id].sort();
  assert.deepEqual(ids(await searchPatients(search)), expectedSeparate);

  const claim = await prisma.patientRecordClaim.create({ data: {
    claimantUserId: online.id, targetPatientId: counter.patient.id, status: "PENDING",
    submittedFullName: "Consolidation Online", submittedContactNumber: online.patient.contactNumber, submittedDateOfBirth: date("1990-01-01"),
  } });
  assert.deepEqual(ids(await searchPatients(search)), expectedSeparate, "A pending request must not combine records.");
  const authId = online.firebaseUid.slice("supabase:".length);
  const pairing = await prisma.patientAccountPairing.create({ data: {
    codeHash: randomBytes(32).toString("hex"), initiatedByUserId: clinic.staffId, targetPatientId: counter.patient.id,
    claimantUserId: online.id, clerkUserId: authId, clerkSessionId: `session_${suffix}`, boundAt: new Date(),
    legacyClaimId: claim.id, legacyClaimUpdatedAt: claim.updatedAt, expiresAt: new Date(Date.now() + 300000),
  } });
  await completeAccountPairing({ actorUserId: clinic.staffId }, pairing.id, { physicalIdChecked: true }, {
    fetchSession: async id => ({ id, userId: authId, status: "active", expireAt: Date.now() / 1000 + 3600 }),
    fetchClerkUser: async () => ({ id: authId, email: online.email, email_confirmed_at: new Date().toISOString(), legalAcceptedAt: new Date().toISOString() }),
  });
  assert.equal((await prisma.patientRecordAccess.findUniqueOrThrow({ where: { patientId: counter.patient.id } })).userId, online.id);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: counter.id } })).status, "ARCHIVED");

  const directory = await searchPatients(search);
  assert.deepEqual(ids(directory), [online.patient.id, separate.patient.id].sort());
  const combined = directory.find(row => row.id === online.patient.id);
  assert.equal(combined.name, "Consolidation Online");
  assert.equal(combined.contactNumber, online.patient.contactNumber);
  assert.equal(combined.hasOnlineAccount, true);
  assert.equal(combined.appointmentCount, 3);
  assert.deepEqual(ids(combined.visitHistory), [oldVisit.id, privateVisit.id, latestVisit.id].sort());
  assert.equal(combined.latestAppointment.id, latestVisit.id);
  assert.equal(combined.hospitalPatientNumber, counter.patient.hospitalPatientNumber);
  assert.deepEqual([...combined.linkedPatientIds].sort(), [online.patient.id, counter.patient.id].sort());
  assert.equal(combined.linkedPatientIdentities.some(row => row.contactNumber === counter.patient.contactNumber), true);
  assert.deepEqual(ids(await searchPatients(counter.patient.contactNumber)), [online.patient.id]);
  assert.deepEqual(ids(await searchPatients("+639123456789")), [online.patient.id]);
  assert.deepEqual(ids(await searchPatients("Consolidation Counter")), [online.patient.id]);
  assert.deepEqual(ids(await searchPatients("Consolidation Online")), [online.patient.id, separate.patient.id].sort(), "An unverified name match remains a separate patient.");
  assert.deepEqual(ids(await searchPatients(search, "ACTIVE", { doctorId: clinic.doctorId })), [online.patient.id]);

  const firstPage = await searchPatients(search, "ACTIVE", { pageSize: 1 });
  assert.deepEqual(ids(firstPage.patients), [separate.patient.id]);
  assert.ok(firstPage.pageInfo.nextCursor);
  const secondPage = await searchPatients(search, "ACTIVE", { pageSize: 1, cursor: firstPage.pageInfo.nextCursor });
  assert.deepEqual(ids(secondPage.patients), [online.patient.id]);
  assert.equal(secondPage.pageInfo.nextCursor, null, "Verified duplicates must be excluded before pagination.");

  for (const actorId of [clinic.doctorUserId, clinic.secretaryId]) {
    const [doctorPatient] = await listDoctorPatients(actorId, { search, records: "COMPLETED" });
    assert.equal(doctorPatient.id, online.patient.id, "Linked-only clinic history must resolve to the canonical patient.");
    assert.equal(doctorPatient.appointmentCount, 2);
    assert.deepEqual(ids(doctorPatient.visitHistory), [oldVisit.id, latestVisit.id].sort());
    assert.equal(JSON.stringify(doctorPatient).includes(privateVisit.diagnosis), false);
    assert.equal(doctorPatient.latestAppointment.id, latestVisit.id);
    const visitPatient = await getDoctorAppointmentPatient(actorId, oldVisit.id);
    assert.equal(visitPatient.id, online.patient.id);
    assert.equal(visitPatient.appointmentCount, 2);
    assert.deepEqual(ids(visitPatient.visitHistory), [oldVisit.id, latestVisit.id].sort());
    assert.equal(visitPatient.latestAppointment.id, latestVisit.id);
    await assert.rejects(getDoctorAppointmentPatient(actorId, privateVisit.id), { statusCode: 404 });
  }
  const otherDoctorPatients = await listDoctorPatients(otherClinic.doctorUserId, { search, records: "COMPLETED" });
  assert.deepEqual(ids(otherDoctorPatients), [online.patient.id]);
  assert.deepEqual(ids(otherDoctorPatients[0].visitHistory), [privateVisit.id]);
  const lookup = await searchWalkInPatients(clinic.secretaryId, { search: counter.patient.contactNumber });
  assert.deepEqual(ids(lookup), [online.patient.id]);
  assert.equal(lookup[0].seenByYourDoctor, true);
  for (const sensitive of [online.email, online.patient.addressLine, counter.patient.hospitalPatientNumber, privateVisit.diagnosis, counter.patient.contactNumber]) {
    assert.equal(JSON.stringify(lookup).includes(sensitive), false, "Global secretary lookup must retain its masked identity-only response.");
  }
  assert.deepEqual(await prisma.appointment.findMany({ select: { id: true, patientId: true }, orderBy: { id: "asc" } }), clinicalIdsBefore);

  const active = await visit(counter.patient.id, clinic.doctorId, clinic.staffId, today, null, { status: "IN_QUEUE" });
  await rejectsWithCode(archivePatient({ actorUserId: clinic.staffId }, online.patient.id, "Cannot hide active linked visit"), "PATIENT_ARCHIVE_ACTIVE_VISIT");
  await prisma.appointment.update({ where: { id: active.id }, data: { status: "CANCELLED" } });
  const bill = await prisma.paymentRecord.create({ data: {
    appointmentId: oldVisit.id, subtotal: 250, amountDue: 250, method: "CASH", status: "UNPAID", isPosted: true,
  } });
  await rejectsWithCode(archivePatient({ actorUserId: clinic.staffId }, online.patient.id, "Cannot hide linked unpaid bill"), "PATIENT_ARCHIVE_UNPAID_BILL");
  await prisma.paymentRecord.update({ where: { id: bill.id }, data: { status: "VERIFIED", amountPaid: 250 } });
  await archivePatient({ actorUserId: clinic.secretaryId }, online.patient.id, "Secretary can archive linked completed history", { assignedDoctorScope: true });
  assert.deepEqual(ids(await searchPatients(search)), [separate.patient.id]);
  assert.deepEqual(ids(await searchPatients(search, "ARCHIVED")), [online.patient.id]);
  assert.deepEqual(ids(await listDoctorPatients(clinic.secretaryId, { search, records: "COMPLETED", view: "ARCHIVED" })), [online.patient.id]);
  await restorePatient({ actorUserId: clinic.staffId }, counter.patient.id);
  assert.deepEqual(ids(await searchPatients(search)), [online.patient.id, separate.patient.id].sort());

  async function legacyArchive() {
    await prisma.archive.upsert({
      where: { entityType_entityId: { entityType: "PATIENT", entityId: counter.patient.id } },
      create: { entityType: "PATIENT", entityId: counter.patient.id, snapshot: {}, reason: "Legacy counter archive", archivedById: clinic.staffId },
      update: { restoredAt: null, restoredById: null, reason: "Legacy counter archive" },
    });
  }
  await legacyArchive();
  assert.deepEqual(ids(await searchPatients(search)), [separate.patient.id]);
  const archived = await searchPatients(search, "ARCHIVED");
  assert.deepEqual(ids(archived), [online.patient.id]);
  assert.equal(archived[0].archive.reason, "Legacy counter archive");
  await restorePatient({ actorUserId: clinic.secretaryId }, online.patient.id, { assignedDoctorScope: true });
  assert.equal(await prisma.archive.count({ where: { entityType: "PATIENT", entityId: { in: [online.patient.id, counter.patient.id] }, restoredAt: null } }), 0);

  await legacyArchive();
  const dayOfWeek = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][date(tomorrow).getUTCDay()];
  await prisma.doctorSchedule.create({ data: {
    doctorId: clinic.doctorId, createdById: clinic.doctorUserId, dayOfWeek, startTime: "10:00", endTime: "11:00",
    slotDurationMinutes: 30, bookingMethod: "APPOINTMENT", effectiveFrom: date(tomorrow), effectiveUntil: date(tomorrow),
  } });
  const returning = await registerWalkIn(clinic.staffId, {
    existingPatientId: counter.patient.id, doctorId: clinic.doctorId, bookingPath: "APPOINTMENT", appointmentDate: tomorrow, startTime: "10:00", endTime: "10:30", invitePatient: false,
  });
  assert.equal(returning.patientId, online.patient.id, "A stale counter ID must create the returning visit on the current patient.");
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: returning.appointmentId } })).patientId, online.patient.id);
  assert.equal(await prisma.archive.count({ where: { entityType: "PATIENT", entityId: { in: [online.patient.id, counter.patient.id] }, restoredAt: null } }), 0);
  assert.deepEqual(await prisma.appointment.findMany({ where: { id: { in: clinicalIdsBefore.map(row => row.id) } }, select: { id: true, patientId: true }, orderBy: { id: "asc" } }), clinicalIdsBefore);
  console.log("Linked patient directory: verified connection, scoped history, search, pagination, archive guards, legacy restore and canonical returning visits passed.");
} finally {
  await prisma.$disconnect();
}
