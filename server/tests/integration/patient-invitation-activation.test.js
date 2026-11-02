import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/config/prisma.js";
import { activatePatientInvitation } from "../../src/services/patientInvitationActivationService.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";

// This suite creates independent fixtures and relies on the disposable runner
// to remove its database, including fixtures left by a failed assertion.
assert.match(new URL(process.env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);

const stamp = randomUUID();
const now = new Date();
let sequence = 0;
let doctor;
let staff;

async function account(roleCode = "PATIENT", { shell = false, grant = true } = {}) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const authUserId = randomUUID();
  const authSessionId = randomUUID();
  const user = await prisma.user.create({ data: {
    email: `invitation-${++sequence}-${stamp}@example.invalid`, roleId: role.id,
    firebaseUid: shell ? null : `supabase:${authUserId}`,
    accountOrigin: shell ? "STAFF_REGISTERED" : "SELF_SIGNUP",
    status: "ACTIVE", emailVerifiedAt: shell ? null : now,
    termsAcceptedAt: now, termsVersion: "1.0",
  } });
  if (!shell) {
    await prisma.userAuthSession.create({ data: {
      id: authSessionId, userId: user.id,
      expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
    } });
    if (grant) await prisma.passwordLoginGrant.create({ data: {
      sessionId: authSessionId, authUserId,
    } });
  }
  return { ...user, authUserId, authSessionId };
}

async function profile(user, label = "Invited") {
  return prisma.patient.create({ data: {
    userId: user.id, firstName: label, lastName: "Patient",
    contactNumber: "09170000000", addressLine: "Disposable invitation fixture",
    dateOfBirth: new Date("1990-01-01"),
  } });
}

async function registration(label = "Counter") {
  const shell = await account("PATIENT", { shell: true });
  const target = await profile(shell, label);
  const appointment = await prisma.appointment.create({ data: {
    patientId: target.id, doctorId: doctor.id, bookedById: staff.id,
    appointmentDate: new Date("2026-11-02"), startTime: "09:00", endTime: "09:30",
    source: "WALK_IN", status: "COMPLETED", diagnosis: "Retained diagnosis",
  } });
  return { shell, target, appointment };
}

async function invitation(patient, record, extra = {}) {
  return prisma.patientInvitation.create({ data: {
    authUserId: patient.authUserId, invitedEmail: patient.email,
    targetPatientId: record.target.id, issuedByUserId: staff.id,
    appointmentId: record.appointment.id,
    expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000), ...extra,
  } });
}

function context(patient) {
  return {
    actorUserId: patient.id, authUserId: patient.authUserId,
    authSessionId: patient.authSessionId,
    ipAddress: "127.0.0.1", userAgent: "invitation-activation-test",
  };
}

function provider(patient, changes = {}) {
  return async () => ({
    id: patient.authUserId, email: patient.email,
    email_confirmed_at: now.toISOString(), legalAcceptedAt: now.toISOString(),
    ...changes,
  });
}

function activate(patient, options = {}) {
  return activatePatientInvitation(context(patient), { fetchUser: provider(patient), ...options });
}

async function owner(record) {
  return (await prisma.patient.findUniqueOrThrow({ where: { id: record.target.id } })).userId;
}

async function blocked(patient, record, options = {}) {
  await assert.rejects(activate(patient, options), (error) => {
    assert.ok(error.statusCode >= 400 && error.statusCode < 500, error.message);
    return true;
  });
  assert.equal(await owner(record), record.shell.id);
  assert.equal((await prisma.patientInvitation.findUniqueOrThrow({
    where: { authUserId: patient.authUserId },
  })).consumedAt, null);
}

try {
  await ensureSystemRoles();
  staff = await account("OPD_STAFF");
  await prisma.oPDStaff.create({ data: {
    userId: staff.id, employeeNumber: `invitation-${stamp}`,
    firstName: "Invitation", lastName: "Staff", contactNumber: `staff-${stamp.slice(0, 8)}`,
    position: "OPD Clerk",
  } });
  const doctorUser = await account("DOCTOR");
  doctor = await prisma.doctor.create({ data: {
    userId: doctorUser.id, firstName: "Invitation", lastName: "Doctor",
    contactNumber: `doctor-${stamp.slice(0, 8)}`, licenseNumber: `invitation-${stamp}`,
    specialization: "General Medicine",
  } });

  const patient = await account();
  const record = await registration();
  const bound = await invitation(patient, record);
  const secondVisit = await prisma.appointment.create({ data: {
    patientId: record.target.id, doctorId: doctor.id, bookedById: staff.id,
    appointmentDate: new Date("2026-10-20"), startTime: "10:00", endTime: "10:30",
    source: "WALK_IN", status: "COMPLETED", diagnosis: "Previous visit retained",
  } });
  const bill = await prisma.paymentRecord.create({ data: {
    appointmentId: secondVisit.id, subtotal: 500, amountDue: 500,
    amountPaid: 500, method: "CASH", status: "VERIFIED",
  } });
  const document = await prisma.medicalRequest.create({ data: {
    patientId: record.target.id, appointmentId: secondVisit.id,
    requestType: "MEDICAL_ABSTRACT", purpose: "Retained document fixture",
    status: "RELEASED", documentStoragePath: "private/invitation-fixture.pdf",
    documentFileName: "existing-record.pdf", releasedAt: now,
  } });
  const notice = await prisma.notification.create({ data: {
    userId: record.shell.id, appointmentId: record.appointment.id,
    type: "QUEUE_UPDATE", channel: "IN_APP", title: "Existing queue notice",
    message: "Retained notification fixture",
  } });
  const connected = await activate(patient);
  assert.deepEqual(connected, {
    connection: { status: "CONSUMED", patientId: record.target.id },
    message: "Your hospital record is connected.",
  });
  assert.equal(await owner(record), patient.id);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: record.shell.id } })).status, "ARCHIVED");
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: secondVisit.id } })).diagnosis,
    "Previous visit retained");
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({ where: { id: bill.id } })).appointmentId, secondVisit.id);
  assert.equal((await prisma.medicalRequest.findUniqueOrThrow({ where: { id: document.id } })).documentStoragePath,
    "private/invitation-fixture.pdf");
  assert.equal((await prisma.notification.findUniqueOrThrow({ where: { id: notice.id } })).userId, patient.id);
  const consumed = await prisma.patientInvitation.findUniqueOrThrow({ where: { id: bound.id } });
  assert.ok(consumed.consumedAt);
  assert.equal(consumed.consumedByUserId, patient.id);
  const replay = await activate(patient);
  assert.deepEqual(replay, connected);
  assert.equal(await prisma.patientRecordAccess.count({ where: { patientId: record.target.id } }), 0);
  const audit = await prisma.auditTrail.findFirstOrThrow({ where: {
    action: "PATIENT_ACCOUNT_CONNECTED", entityId: bound.id,
  } });
  assert.equal(audit.newValues.connectionMode, "STAFF_ISSUED_INVITATION");
  assert.notEqual(audit.newValues.physicalIdChecked, true);

  const existing = await account();
  const currentProfile = await profile(existing, "Current");
  const oldRecord = await registration("Previous");
  await invitation(existing, oldRecord);
  await activate(existing);
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: currentProfile.id } })).userId, existing.id);
  assert.equal(await owner(oldRecord), oldRecord.shell.id);
  const access = await prisma.patientRecordAccess.findUniqueOrThrow({ where: { patientId: oldRecord.target.id } });
  assert.equal(access.userId, existing.id);
  assert.equal(access.verifiedById, staff.id);
  await activate(existing);
  assert.equal(await prisma.patientRecordAccess.count({ where: { patientId: oldRecord.target.id } }), 1);

  const wrongIdentity = await account();
  const wrongRecord = await registration();
  await invitation(wrongIdentity, wrongRecord);
  await blocked(wrongIdentity, wrongRecord, { fetchUser: provider(wrongIdentity, { id: randomUUID() }) });
  await blocked(wrongIdentity, wrongRecord, { fetchUser: provider(wrongIdentity, { email: "somebody-else@example.invalid" }) });
  await blocked(wrongIdentity, wrongRecord, { fetchUser: provider(wrongIdentity, { email_confirmed_at: null }) });

  // Matching email or user-editable provider metadata cannot replace a binding
  // produced by the staff invitation response.
  const unbound = await account();
  const unboundRecord = await registration();
  await assert.rejects(activate(unbound, { fetchUser: provider(unbound, {
    user_metadata: { targetPatientId: unboundRecord.target.id, invitation: true },
  }) }), (error) => error.statusCode >= 400 && error.statusCode < 500);
  assert.equal(await owner(unboundRecord), unboundRecord.shell.id);
  assert.equal(await prisma.patientInvitation.count({ where: { authUserId: unbound.authUserId } }), 0);

  const noGrant = await account("PATIENT", { grant: false });
  const noGrantRecord = await registration();
  await invitation(noGrant, noGrantRecord);
  await blocked(noGrant, noGrantRecord);
  await prisma.passwordLoginGrant.create({ data: { sessionId: noGrant.authSessionId, authUserId: randomUUID() } });
  await blocked(noGrant, noGrantRecord);

  for (const extra of [
    { expiresAt: new Date(now.getTime() - 1) },
    { revokedAt: now },
  ]) {
    const unavailable = await account();
    const unavailableRecord = await registration();
    await invitation(unavailable, unavailableRecord, extra);
    await blocked(unavailable, unavailableRecord);
  }

  const crossingDeadline = await account();
  const crossingRecord = await registration();
  await invitation(crossingDeadline, crossingRecord, {
    expiresAt: new Date(now.getTime() + 1000),
  });
  let deadlineClockReads = 0;
  await blocked(crossingDeadline, crossingRecord, {
    currentTime: () => deadlineClockReads++ === 0 ? now : new Date(now.getTime() + 2000),
  });
  assert.equal(deadlineClockReads, 2, "expiry is rechecked immediately before consumption");

  const claimed = await account();
  const claimedRecord = await registration();
  await invitation(claimed, claimedRecord);
  await prisma.user.update({ where: { id: claimedRecord.shell.id }, data: {
    firebaseUid: `supabase:${randomUUID()}`, accountOrigin: "SELF_SIGNUP", emailVerifiedAt: now,
  } });
  await blocked(claimed, claimedRecord);

  for (const status of ["DISMISSED", "REJECTED"]) {
    const declined = await account();
    const declinedRecord = await registration();
    await invitation(declined, declinedRecord);
    await prisma.patientRecordClaim.create({ data: {
      claimantUserId: declined.id, targetPatientId: declinedRecord.target.id,
      status, resolvedAt: now,
    } });
    await blocked(declined, declinedRecord);
  }

  const competing = await account();
  const competitor = await account();
  const competingRecord = await registration();
  await invitation(competing, competingRecord);
  await prisma.patientRecordClaim.create({ data: {
    claimantUserId: competitor.id, targetPatientId: competingRecord.target.id,
    status: "PENDING", submittedFullName: "Competing patient",
  } });
  await blocked(competing, competingRecord);

  const inactiveIssuerPatient = await account();
  const inactiveIssuerRecord = await registration();
  await invitation(inactiveIssuerPatient, inactiveIssuerRecord);
  await prisma.user.update({ where: { id: staff.id }, data: { status: "SUSPENDED" } });
  await blocked(inactiveIssuerPatient, inactiveIssuerRecord);
  await prisma.user.update({ where: { id: staff.id }, data: { status: "ACTIVE" } });
  await prisma.oPDStaff.update({ where: { userId: staff.id }, data: { isActive: false } });
  await blocked(inactiveIssuerPatient, inactiveIssuerRecord);
  await prisma.oPDStaff.update({ where: { userId: staff.id }, data: { isActive: true } });

  const missingPermission = await account();
  const missingPermissionRecord = await registration();
  await invitation(missingPermission, missingPermissionRecord);
  const reviewPermission = await prisma.permission.findUniqueOrThrow({
    where: { code: "PATIENT_RECORD_CLAIM_REVIEW" },
  });
  await prisma.rolePermission.delete({ where: { roleId_permissionId: {
    roleId: staff.roleId, permissionId: reviewPermission.id,
  } } });
  await blocked(missingPermission, missingPermissionRecord);
  await prisma.rolePermission.create({ data: { roleId: staff.roleId, permissionId: reviewPermission.id } });

  const rollback = await account();
  const rollbackRecord = await registration();
  await invitation(rollback, rollbackRecord);
  await assert.rejects(activate(rollback, { audit: async () => { throw new Error("audit unavailable"); } }),
    /audit unavailable/);
  assert.equal(await owner(rollbackRecord), rollbackRecord.shell.id);
  assert.equal((await prisma.patientInvitation.findUniqueOrThrow({
    where: { authUserId: rollback.authUserId },
  })).consumedAt, null);

  const first = await account();
  const second = await account();
  const racedRecord = await registration();
  await invitation(first, racedRecord);
  await invitation(second, racedRecord);
  const race = await Promise.allSettled([activate(first), activate(second)]);
  assert.equal(race.filter((result) => result.status === "fulfilled").length, 1);
  assert.ok([first.id, second.id].includes(await owner(racedRecord)));
  assert.equal(await prisma.patientInvitation.count({ where: {
    targetPatientId: racedRecord.target.id, consumedAt: { not: null },
  } }), 1);

  console.log("Invitation activation, exact identity/email, password login proof, retained history, replay, existing profile access, invalid bindings, claims, issuer authorization, rollback and concurrent ownership passed.");
} finally {
  await prisma.$disconnect();
}
