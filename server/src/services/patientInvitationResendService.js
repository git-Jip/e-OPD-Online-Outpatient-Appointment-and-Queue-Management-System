import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { lockUserForUpdate, runSerializableTransaction } from "../common/utils/transaction.js";
import { writeAuditTrail } from "./auditService.js";
import { isInvitationEligibleUser, sendPatientInvitation } from "./patientInvitationService.js";
import { resendPatientInvitationSchema } from "../common/validators/staffSchemas.js";

const invitationEvidence = {
  user: { include: { role: true } },
  verifiedAccountAccess: { select: { id: true } },
  accountInvitations: true,
  appointments: {
    where: { source: "WALK_IN" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, patientInvitationEmail: true, bookedById: true },
  },
};

function invitationCandidate(patient) {
  if (!patient || !isInvitationEligibleUser(patient.user) || !patient.user.role.isActive ||
      patient.verifiedAccountAccess || patient.accountInvitations.length > 1) return null;
  const invitation = patient.accountInvitations[0];
  if (invitation) {
    if (invitation.consumedAt || invitation.revokedAt) return null;
    const appointment = patient.appointments.find((item) => item.id === invitation.appointmentId);
    if (!appointment || appointment.bookedById !== invitation.issuedByUserId ||
        (appointment.patientInvitationEmail && appointment.patientInvitationEmail !== invitation.invitedEmail)) return null;
    return { email: invitation.invitedEmail, actorUserId: invitation.issuedByUserId,
      appointmentId: appointment.id, authUserId: invitation.authUserId };
  }
  const saved = patient.appointments.filter((item) => item.patientInvitationEmail);
  // Conflicting destinations require review instead of selecting another address.
  if (new Set(saved.map((item) => item.patientInvitationEmail)).size !== 1) return null;
  return { email: saved[0].patientInvitationEmail, actorUserId: saved[0].bookedById,
    appointmentId: saved[0].id, authUserId: null };
}

async function requireInvitationStaff(database, userId) {
  const staff = await database.user.findUnique({
    where: { id: userId }, include: { role: true, opdStaff: true },
  });
  const permission = staff && await database.rolePermission.findFirst({
    where: { roleId: staff.roleId, permission: { code: "PATIENT_RECORD_CLAIM_REVIEW" } },
    select: { roleId: true },
  });
  if (!staff || staff.status !== "ACTIVE" || staff.deletedAt || !staff.role.isActive ||
      staff.role.code !== "OPD_STAFF" || !staff.opdStaff?.isActive || !permission) {
    throw new AppError("You do not have access to resend this invitation.", 403);
  }
}

function legacyInvitationRegistration(patient, attempted) {
  if (!patient || !isInvitationEligibleUser(patient.user) || !patient.user.role.isActive ||
      patient.verifiedAccountAccess || patient.accountInvitations.length ||
      patient.appointments.some((item) => item.patientInvitationEmail)) return null;
  return patient.appointments.find((item) => attempted.has(item.id)) ?? null;
}

export async function getPatientInvitationStates(patients, database = prisma) {
  const ids = patients.filter((patient) => isInvitationEligibleUser(patient.user)).map((patient) => patient.id);
  if (!ids.length) return new Map();
  const records = await database.patient.findMany({ where: { id: { in: ids } }, include: invitationEvidence });
  const appointmentIds = records.flatMap((patient) => patient.appointments.map((item) => item.id));
  const attempts = appointmentIds.length ? await database.auditTrail.findMany({
    where: { action: "PATIENT_INVITATION_ATTEMPT", entityType: "APPOINTMENT", entityId: { in: appointmentIds } },
    select: { entityId: true },
  }) : [];
  const attempted = new Set(attempts.map((item) => item.entityId));
  return new Map(records.map((patient) => [patient.id, {
    hasEmailInvitation: patient.accountInvitations.length > 0 ||
      patient.appointments.some((item) => item.patientInvitationEmail || attempted.has(item.id)),
    canResendInvitation: Boolean(invitationCandidate(patient)),
    canRestoreInvitationEmail: Boolean(legacyInvitationRegistration(patient, attempted)),
  }]));
}

export async function resendPatientInvitation(context, patientId, clientOrigin, options = {}) {
  const { database = prisma, audit = writeAuditTrail, input: rawInput = {}, ...deliveryOptions } = options;
  const input = resendPatientInvitationSchema.parse(rawInput);
  const candidate = await runSerializableTransaction(database, async (transaction) => {
    await lockUserForUpdate(transaction, context.actorUserId);
    await requireInvitationStaff(transaction, context.actorUserId);
    await transaction.$queryRaw`
      SELECT "id" FROM "PatientProfile" WHERE "id" = ${patientId}::uuid FOR UPDATE
    `;
    const patient = await transaction.patient.findUnique({ where: { id: patientId }, include: invitationEvidence });
    if (!patient || await transaction.archive.findFirst({
      where: { entityType: "PATIENT", entityId: patientId, restoredAt: null }, select: { id: true },
    })) {
      throw new AppError("No invitation is available to resend for this patient.", 409);
    }
    let saved = invitationCandidate(patient);
    if (input.email) {
      if (saved && saved.email !== input.email) {
        throw new AppError("Use the email already saved for this invitation.", 409);
      }
      if (!saved) {
        const attempts = await transaction.auditTrail.findMany({
          where: { action: "PATIENT_INVITATION_ATTEMPT", entityType: "APPOINTMENT",
            entityId: { in: patient.appointments.map((item) => item.id) } },
          select: { entityId: true },
        });
        const registration = legacyInvitationRegistration(patient, new Set(attempts.map((item) => item.entityId)));
        if (!registration) throw new AppError("No invitation is available to resend for this patient.", 409);
        await requireInvitationStaff(transaction, registration.bookedById);
        await transaction.appointment.update({ where: { id: registration.id }, data: {
          patientInvitationEmail: input.email,
        } });
        await audit({
          ...context, database: transaction, action: "PATIENT_INVITATION_EMAIL_CONFIRMED",
          entityType: "APPOINTMENT", entityId: registration.id,
          newValues: { patientId, physicalIdChecked: true, emailConfirmed: true },
        });
        saved = { email: input.email, actorUserId: registration.bookedById,
          appointmentId: registration.id, authUserId: null };
      }
    }
    if (!saved) throw new AppError("Confirm the patient’s email before sending this invitation.", 409);
    // Another staff member may resend, but cannot replace the original authority,
    // destination, receiving identity, or registration appointment.
    await requireInvitationStaff(transaction, saved.actorUserId);
    return saved;
  });
  const result = await sendPatientInvitation({
    ...deliveryOptions, database, clientOrigin, patientId,
    email: candidate.email, actorUserId: candidate.actorUserId, appointmentId: candidate.appointmentId,
    expectedAuthUserId: candidate.authUserId,
  });
  await audit({
    ...context, action: "PATIENT_INVITATION_RESENT", entityType: "PATIENT", entityId: patientId,
    newValues: { invitationSent: result.sent, reasonCode: result.reason ?? null },
  });
  if (!result.sent) throw new AppError("The invitation could not be sent. Please try again later.", 503,
    input.email ? { code: "INVITATION_EMAIL_SAVED" } : undefined);
  return { invitationSent: true, message: "Invitation sent. Ask the patient to check their email." };
}
