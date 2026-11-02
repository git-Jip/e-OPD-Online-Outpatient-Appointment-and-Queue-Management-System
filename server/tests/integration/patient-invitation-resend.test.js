import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../../src/config/prisma.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { searchPatients } from "../../src/services/staffService.js";
import { resendPatientInvitation } from "../../src/services/patientInvitationResendService.js";
import { activatePatientInvitation } from "../../src/services/patientInvitationActivationService.js";
import { resendPatientInvitationSchema } from "../../src/common/validators/staffSchemas.js";

assert.match(new URL(process.env.DATABASE_URL).pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/);

const stamp = randomUUID();
const now = new Date();
const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
const origin = "http://localhost:5173";
let sequence = 0;
let originalStaff;
let currentStaff;
let doctor;

async function account(roleCode = "PATIENT", shell = false) {
  const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
  const authUserId = randomUUID();
  const authSessionId = randomUUID();
  const user = await prisma.user.create({ data: {
    roleId: role.id, email: `resend-${++sequence}-${stamp}@example.invalid`,
    firebaseUid: shell ? null : `supabase:${authUserId}`,
    accountOrigin: shell ? "STAFF_REGISTERED" : "SELF_SIGNUP",
    emailVerifiedAt: shell ? null : now,
    termsAcceptedAt: now, termsVersion: "1.0",
  } });
  if (!shell) {
    await prisma.userAuthSession.create({ data: {
      id: authSessionId, userId: user.id, expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
    } });
    await prisma.passwordLoginGrant.create({ data: { sessionId: authSessionId, authUserId } });
  }
  if (roleCode === "OPD_STAFF") await prisma.oPDStaff.create({ data: {
    userId: user.id, employeeNumber: `R-${sequence}-${stamp}`,
    firstName: "Resend", lastName: "Staff", contactNumber: `0917${String(sequence).padStart(7, "0")}`,
    position: "OPD Clerk",
  } });
  return { ...user, authUserId, authSessionId };
}

async function registration() {
  const shell = await account("PATIENT", true);
  const label = `Resend${sequence}${stamp}`;
  const target = await prisma.patient.create({ data: {
    userId: shell.id, firstName: label, lastName: "Patient",
    contactNumber: "09170000000", addressLine: "Disposable resend fixture",
    dateOfBirth: new Date("1990-01-01"),
  } });
  const appointment = await prisma.appointment.create({ data: {
    patientId: target.id, doctorId: doctor.id, bookedById: originalStaff.id,
    appointmentDate: new Date("2026-11-02"), startTime: "09:00", endTime: "09:30",
    source: "WALK_IN", status: "COMPLETED", diagnosis: "Original visit retained",
  } });
  return { shell, target, appointment, label };
}

async function binding(record, extra = {}) {
  const recipient = await account();
  const invitation = await prisma.patientInvitation.create({ data: {
    authUserId: recipient.authUserId, invitedEmail: recipient.email,
    targetPatientId: record.target.id, issuedByUserId: originalStaff.id,
    appointmentId: record.appointment.id, createdAt: yesterday,
    expiresAt: new Date(now.getTime() + 60 * 60 * 1000), ...extra,
  } });
  return { recipient, invitation };
}

function context(actor = currentStaff) {
  return { actorUserId: actor.id, ipAddress: "127.0.0.1", userAgent: "invitation-resend-test" };
}

async function directoryEntry(record) {
  const result = await searchPatients(record.label);
  return result.find((patient) => patient.id === record.target.id);
}

async function rejectsWithoutSending(record, options = {}, actor = currentStaff) {
  let calls = 0;
  await assert.rejects(resendPatientInvitation(context(actor), record.target.id, origin, {
    configured: true,
    createInvitation: async () => { calls += 1; throw new Error("Provider must not be called."); },
    ...options,
  }), (error) => error.statusCode >= 400 && error.statusCode < 600);
  assert.equal(calls, 0);
}

try {
  await ensureSystemRoles();
  originalStaff = await account("OPD_STAFF");
  currentStaff = await account("OPD_STAFF");
  const doctorUser = await account("DOCTOR");
  doctor = await prisma.doctor.create({ data: {
    userId: doctorUser.id, firstName: "Resend", lastName: "Doctor",
    contactNumber: "09179999999", licenseNumber: `R-${stamp}`, specialization: "General Medicine",
  } });

  const noEmail = await registration();
  const noEmailEntry = await directoryEntry(noEmail);
  assert.equal(noEmailEntry.hasEmailInvitation, false);
  assert.equal(noEmailEntry.canResendInvitation, false);
  assert.equal(noEmailEntry.canRestoreInvitationEmail, false);
  await rejectsWithoutSending(noEmail);
  const confirmedEmail = { email: "legacy@example.invalid", physicalIdChecked: true, emailConfirmed: true };
  await rejectsWithoutSending(noEmail, { input: confirmedEmail });
  for (const invalid of [{ email: confirmedEmail.email }, { ...confirmedEmail, physicalIdChecked: false },
    { ...confirmedEmail, emailConfirmed: false }, { ...confirmedEmail, email: "invalid" },
    { ...confirmedEmail, targetPatientId: randomUUID() }]) {
    assert.equal(resendPatientInvitationSchema.safeParse(invalid).success, false);
  }

  const historicalAttempt = await registration();
  await prisma.auditTrail.create({ data: {
    actorUserId: originalStaff.id, action: "PATIENT_INVITATION_ATTEMPT",
    entityType: "APPOINTMENT", entityId: historicalAttempt.appointment.id,
    newValues: { outcome: "failed", reasonCode: "unavailable" },
  } });
  const historicalEntry = await directoryEntry(historicalAttempt);
  assert.equal(historicalEntry.hasEmailInvitation, true);
  assert.equal(historicalEntry.canResendInvitation, false,
    "A historical attempt without its email cannot authorize a guessed address.");
  assert.equal(historicalEntry.canRestoreInvitationEmail, true);
  await rejectsWithoutSending(historicalAttempt);
  await prisma.user.update({ where: { id: originalStaff.id }, data: { status: "SUSPENDED" } });
  await rejectsWithoutSending(historicalAttempt, { input: confirmedEmail });
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: historicalAttempt.appointment.id } }))
    .patientInvitationEmail, null, "An inactive original issuer cannot authorize saving an address.");
  await prisma.user.update({ where: { id: originalStaff.id }, data: { status: "ACTIVE" } });
  await assert.rejects(resendPatientInvitation(context(), historicalAttempt.target.id, origin, {
    input: confirmedEmail, configured: true, createInvitation: async () => { throw new Error("Delivery unavailable"); },
  }), (error) => error.statusCode === 503 && error.details?.code === "INVITATION_EMAIL_SAVED");
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: historicalAttempt.appointment.id } }))
    .patientInvitationEmail, confirmedEmail.email);
  const confirmationAudit = await prisma.auditTrail.findFirstOrThrow({ where: {
    action: "PATIENT_INVITATION_EMAIL_CONFIRMED", entityId: historicalAttempt.appointment.id,
  } });
  assert.equal(confirmationAudit.actorUserId, currentStaff.id);
  assert.equal(confirmationAudit.newValues.physicalIdChecked, true);
  assert.equal(confirmationAudit.newValues.emailConfirmed, true);
  assert.ok(!JSON.stringify(confirmationAudit.newValues).includes(confirmedEmail.email));
  const recoveredEntry = await directoryEntry(historicalAttempt);
  assert.equal(recoveredEntry.canResendInvitation, true);
  assert.equal(recoveredEntry.canRestoreInvitationEmail, false);
  await rejectsWithoutSending(historicalAttempt, { input: { ...confirmedEmail, email: "another@example.invalid" } });
  const recoveredAuthId = randomUUID();
  await resendPatientInvitation(context(), historicalAttempt.target.id, origin, {
    configured: true, createInvitation: async (payload) => {
      assert.equal(payload.emailAddress, confirmedEmail.email);
      return { id: recoveredAuthId, email: confirmedEmail.email };
    },
  });
  const recoveredBinding = await prisma.patientInvitation.findUniqueOrThrow({ where: { authUserId: recoveredAuthId } });
  assert.equal(recoveredBinding.targetPatientId, historicalAttempt.target.id);
  assert.equal(recoveredBinding.issuedByUserId, originalStaff.id);
  assert.equal(recoveredBinding.appointmentId, historicalAttempt.appointment.id);
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: historicalAttempt.target.id } })).userId,
    historicalAttempt.shell.id, "Restoring an invitation email does not connect the record.");

  const savedEmailRecord = await registration();
  const savedEmailRecipient = await account();
  await prisma.appointment.update({ where: { id: savedEmailRecord.appointment.id }, data: {
    patientInvitationEmail: savedEmailRecipient.email,
  } });
  const savedEmailEntry = await directoryEntry(savedEmailRecord);
  assert.equal(savedEmailEntry.hasEmailInvitation, true);
  assert.equal(savedEmailEntry.canResendInvitation, true,
    "A failed first send retains its authorized registration email for retry.");
  let savedEmailPayload;
  const firstSuccess = await resendPatientInvitation(context(), savedEmailRecord.target.id, origin, {
    configured: true, currentTime: () => now,
    createInvitation: async (payload) => {
      savedEmailPayload = payload;
      return { id: savedEmailRecipient.authUserId, email: savedEmailRecipient.email };
    },
  });
  assert.equal(firstSuccess.invitationSent, true);
  assert.equal(savedEmailPayload.emailAddress, savedEmailRecipient.email);
  const firstBinding = await prisma.patientInvitation.findUniqueOrThrow({
    where: { authUserId: savedEmailRecipient.authUserId },
  });
  assert.equal(firstBinding.targetPatientId, savedEmailRecord.target.id);
  assert.equal(firstBinding.issuedByUserId, originalStaff.id);
  assert.equal(firstBinding.appointmentId, savedEmailRecord.appointment.id);

  const savedFailureRecord = await registration();
  const savedFailureRecipient = await account();
  await prisma.appointment.update({ where: { id: savedFailureRecord.appointment.id }, data: {
    patientInvitationEmail: savedFailureRecipient.email,
  } });
  for (const createInvitation of [
    async () => ({ id: randomUUID(), email: "different@example.invalid" }),
    async () => { throw new Error("Provider unavailable."); },
  ]) {
    await assert.rejects(resendPatientInvitation(context(), savedFailureRecord.target.id, origin, {
      configured: true, createInvitation,
    }), (error) => error.statusCode >= 400 && error.statusCode < 600);
    assert.equal(await prisma.patientInvitation.count({ where: { targetPatientId: savedFailureRecord.target.id } }), 0);
    assert.equal((await prisma.appointment.findUniqueOrThrow({
      where: { id: savedFailureRecord.appointment.id },
    })).patientInvitationEmail, savedFailureRecipient.email);
  }

  const expiredRecord = await registration();
  const expired = await binding(expiredRecord, { expiresAt: new Date(now.getTime() - 1000) });
  const expiredEntry = await directoryEntry(expiredRecord);
  assert.equal(expiredEntry.hasEmailInvitation, true);
  assert.equal(expiredEntry.canResendInvitation, true, "Expired email invitations can be resent.");
  await rejectsWithoutSending(expiredRecord, { input: confirmedEmail });
  // Another active staff member may resend the exact original invitation
  // while its original issuing authority remains valid.
  let sentPayload;
  const resent = await resendPatientInvitation(context(), expiredRecord.target.id, origin, {
    configured: true, currentTime: () => now,
    createInvitation: async (payload) => {
      sentPayload = payload;
      return { id: expired.recipient.authUserId, email: expired.recipient.email };
    },
  });
  assert.equal(resent.invitationSent, true);
  assert.equal(resent.message, "Invitation sent. Ask the patient to check their email.");
  assert.equal(sentPayload.emailAddress, expired.invitation.invitedEmail);
  assert.equal(sentPayload.redirectUrl, `${origin}/auth/complete?mode=invitation`);
  const refreshed = await prisma.patientInvitation.findUniqueOrThrow({ where: { id: expired.invitation.id } });
  assert.equal(refreshed.authUserId, expired.invitation.authUserId);
  assert.equal(refreshed.invitedEmail, expired.invitation.invitedEmail);
  assert.equal(refreshed.targetPatientId, expiredRecord.target.id);
  assert.equal(refreshed.issuedByUserId, originalStaff.id);
  assert.equal(refreshed.appointmentId, expiredRecord.appointment.id);
  assert.equal(refreshed.createdAt.getTime(), expired.invitation.createdAt.getTime());
  assert.equal(refreshed.expiresAt.getTime(), now.getTime() + 24 * 60 * 60 * 1000);
  assert.equal((await prisma.patient.findUniqueOrThrow({ where: { id: expiredRecord.target.id } })).userId,
    expiredRecord.shell.id, "Resending does not claim the record.");
  const activated = await activatePatientInvitation({
    actorUserId: expired.recipient.id, authUserId: expired.recipient.authUserId,
    authSessionId: expired.recipient.authSessionId,
  }, { fetchUser: async () => ({
    id: expired.recipient.authUserId, email: expired.recipient.email,
    email_confirmed_at: now.toISOString(), legalAcceptedAt: now.toISOString(),
  }) });
  assert.equal(activated.connection.patientId, expiredRecord.target.id);
  assert.equal((await prisma.appointment.findUniqueOrThrow({ where: { id: expiredRecord.appointment.id } })).diagnosis,
    "Original visit retained");

  for (const extra of [
    { consumedAt: now, consumedByUserId: expired.recipient.id },
    { revokedAt: now },
  ]) {
    const record = await registration();
    const { invitation } = await binding(record, extra);
    const entry = await directoryEntry(record);
    assert.equal(entry.canResendInvitation, false);
    assert.equal(entry.canRestoreInvitationEmail, false);
    await rejectsWithoutSending(record);
    await rejectsWithoutSending(record, { input: confirmedEmail });
    assert.deepEqual(await prisma.patientInvitation.findUniqueOrThrow({ where: { id: invitation.id } }), invitation);
  }

  const linkedRecord = await registration();
  await binding(linkedRecord);
  await prisma.user.update({ where: { id: linkedRecord.shell.id }, data: {
    firebaseUid: `supabase:${randomUUID()}`, accountOrigin: "SELF_SIGNUP", emailVerifiedAt: now,
  } });
  assert.equal((await directoryEntry(linkedRecord)).canResendInvitation, false);
  await rejectsWithoutSending(linkedRecord);
  await rejectsWithoutSending(linkedRecord, { input: confirmedEmail });

  const archivedRecord = await registration();
  await binding(archivedRecord);
  await prisma.archive.create({ data: {
    entityType: "PATIENT", entityId: archivedRecord.target.id,
    snapshot: {}, archivedById: currentStaff.id,
  } });
  await rejectsWithoutSending(archivedRecord);
  await rejectsWithoutSending(archivedRecord, { input: confirmedEmail });

  const accessRecord = await registration();
  const accessBinding = await binding(accessRecord);
  await prisma.patientRecordAccess.create({ data: {
    userId: accessBinding.recipient.id, patientId: accessRecord.target.id, verifiedById: currentStaff.id,
  } });
  assert.equal((await directoryEntry(accessRecord)).canResendInvitation, false);
  await rejectsWithoutSending(accessRecord);

  const providerRecord = await registration();
  const providerBinding = await binding(providerRecord);
  for (const createInvitation of [
    async () => ({ id: randomUUID(), email: providerBinding.recipient.email }),
    async () => ({ id: providerBinding.recipient.authUserId, email: "different@example.invalid" }),
    async () => { throw new Error("Provider unavailable."); },
  ]) {
    await assert.rejects(resendPatientInvitation(context(), providerRecord.target.id, origin, {
      configured: true, createInvitation,
    }), (error) => error.statusCode >= 400 && error.statusCode < 600);
    assert.deepEqual(await prisma.patientInvitation.findUniqueOrThrow({
      where: { id: providerBinding.invitation.id },
    }), providerBinding.invitation);
  }

  const unauthorized = await registration();
  await binding(unauthorized);
  await prisma.user.update({ where: { id: originalStaff.id }, data: { status: "SUSPENDED" } });
  await rejectsWithoutSending(unauthorized);
  await prisma.user.update({ where: { id: originalStaff.id }, data: { status: "ACTIVE" } });
  await prisma.user.update({ where: { id: currentStaff.id }, data: { status: "SUSPENDED" } });
  await rejectsWithoutSending(unauthorized);
  await prisma.user.update({ where: { id: currentStaff.id }, data: { status: "ACTIVE" } });
  await prisma.oPDStaff.update({ where: { userId: currentStaff.id }, data: { isActive: false } });
  await rejectsWithoutSending(unauthorized);
  await prisma.oPDStaff.update({ where: { userId: currentStaff.id }, data: { isActive: true } });
  const reviewPermission = await prisma.permission.findUniqueOrThrow({ where: { code: "PATIENT_RECORD_CLAIM_REVIEW" } });
  await prisma.rolePermission.delete({ where: { roleId_permissionId: {
    roleId: currentStaff.roleId, permissionId: reviewPermission.id,
  } } });
  await rejectsWithoutSending(unauthorized);
  await prisma.rolePermission.create({ data: { roleId: currentStaff.roleId, permissionId: reviewPermission.id } });

  const ambiguous = await registration();
  await binding(ambiguous);
  await binding(ambiguous);
  assert.equal((await directoryEntry(ambiguous)).canResendInvitation, false);
  await rejectsWithoutSending(ambiguous);

  console.log("Invitation resend eligibility, staff-confirmed legacy email recovery, delivery retries, original email and identity, retained history, terminal bindings, permissions and ambiguity passed.");
} finally {
  await prisma.$disconnect();
}
