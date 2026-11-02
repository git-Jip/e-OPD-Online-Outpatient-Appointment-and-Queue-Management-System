import { prisma } from "../config/prisma.js";
import { identityClient } from "../security/supabaseIdentity.js";
import { AppError } from "../common/utils/AppError.js";
import { lockUserForUpdate, runSerializableTransaction } from "../common/utils/transaction.js";
import { getLegalAcceptedAt, getVerifiedPrimaryEmail } from "./authService.js";
import { writeAuditTrail } from "./auditService.js";
import { isInvitationEligibleUser } from "./patientInvitationService.js";
import { transferCounterPatient } from "./patientAccountTransferService.js";

function unavailable() {
  return new AppError("This hospital record invitation is unavailable. Ask OPD staff for help.", 409);
}

export async function activatePatientInvitation(context, options = {}) {
  const {
    database = prisma,
    fetchUser = (id) => identityClient.users.getUser(id),
    currentTime = () => new Date(),
    audit = writeAuditTrail,
  } = options;
  if (!context.authUserId || !context.authSessionId) {
    throw new AppError("Sign in with your new password to connect your hospital record.", 401);
  }
  // Invite-link and recovery sessions pass normal authentication. This action
  // additionally requires an explicit successful application password login.
  const grant = await database.passwordLoginGrant.findUnique({
    where: { sessionId: context.authSessionId },
  });
  if (!grant || grant.authUserId !== context.authUserId) {
    throw new AppError("Sign in with your new password to connect your hospital record.", 401,
      { code: "PASSWORD_LOGIN_REQUIRED" });
  }
  let providerUser;
  try { providerUser = await fetchUser(context.authUserId); }
  catch { throw new AppError("Account verification is temporarily unavailable.", 503); }
  if (providerUser?.id !== context.authUserId) throw unavailable();
  const verifiedEmail = getVerifiedPrimaryEmail(providerUser);
  getLegalAcceptedAt(providerUser);

  const connection = await runSerializableTransaction(database, async (transaction) => {
    await lockUserForUpdate(transaction, context.actorUserId);
    const initial = await transaction.patientInvitation.findUnique({
      where: { authUserId: context.authUserId },
    });
    if (!initial) throw unavailable();
    await transaction.$queryRaw`
      SELECT "id" FROM "PatientProfile" WHERE "id" = ${initial.targetPatientId}::uuid FOR UPDATE
    `;
    await transaction.$queryRaw`
      SELECT "id" FROM "PatientInvitation" WHERE "id" = ${initial.id}::uuid FOR UPDATE
    `;
    const invitation = await transaction.patientInvitation.findUnique({ where: { id: initial.id } });
    const claimant = await transaction.user.findUnique({
      where: { id: context.actorUserId }, include: { role: true, patient: { select: { id: true } } },
    });
    const now = currentTime();
    const session = await transaction.userAuthSession.findUnique({ where: { id: context.authSessionId } });
    const lockedGrant = await transaction.passwordLoginGrant.findUnique({ where: { sessionId: context.authSessionId } });
    if (!claimant || claimant.status !== "ACTIVE" || claimant.deletedAt ||
        claimant.role.code !== "PATIENT" || !claimant.role.isActive ||
        claimant.accountOrigin !== "SELF_SIGNUP" || !claimant.emailVerifiedAt || !claimant.termsAcceptedAt ||
        claimant.firebaseUid !== `supabase:${context.authUserId}` ||
        claimant.email.trim().toLowerCase() !== verifiedEmail ||
        !session || session.userId !== claimant.id || session.revokedAt || session.expiresAt <= now ||
        !lockedGrant || lockedGrant.authUserId !== context.authUserId ||
        !invitation || invitation.authUserId !== context.authUserId ||
        invitation.invitedEmail !== verifiedEmail || invitation.targetPatientId !== initial.targetPatientId) {
      throw unavailable();
    }
    const target = await transaction.patient.findUnique({
      where: { id: invitation.targetPatientId }, include: { user: { include: { role: true } } },
    });
    const access = await transaction.patientRecordAccess.findUnique({ where: { patientId: invitation.targetPatientId } });
    if (invitation.consumedAt) {
      if (invitation.consumedByUserId === claimant.id &&
          (target?.userId === claimant.id || access?.userId === claimant.id)) {
        return { status: "CONSUMED", patientId: invitation.targetPatientId };
      }
      throw unavailable();
    }
    if (invitation.revokedAt || invitation.expiresAt <= now ||
        !target || !isInvitationEligibleUser(target.user) || !target.user.role.isActive || access ||
        await transaction.archive.findFirst({ where: {
          entityType: "PATIENT", entityId: target.id, restoredAt: null,
        }, select: { id: true } })) throw unavailable();
    const staff = await transaction.user.findUnique({
      where: { id: invitation.issuedByUserId }, include: { role: true, opdStaff: true },
    });
    const permission = staff && await transaction.rolePermission.findFirst({
      where: { roleId: staff.roleId, permission: { code: "PATIENT_RECORD_CLAIM_REVIEW" } },
      select: { roleId: true },
    });
    const appointment = await transaction.appointment.findUnique({ where: { id: invitation.appointmentId } });
    if (!staff || staff.status !== "ACTIVE" || staff.deletedAt ||
        staff.role.code !== "OPD_STAFF" || !staff.role.isActive || !staff.opdStaff?.isActive || !permission ||
        !appointment || appointment.patientId !== target.id || appointment.source !== "WALK_IN" ||
        appointment.bookedById !== staff.id) throw unavailable();
    const conflict = await transaction.patientRecordClaim.findFirst({
      where: {
        OR: [{ targetPatientId: target.id }, { claimantUserId: claimant.id }],
        AND: [{ OR: [
          { status: "PENDING" },
          { status: { in: ["DISMISSED", "REJECTED"] }, updatedAt: { gte: invitation.createdAt } },
        ] }],
      }, select: { id: true },
    });
    if (conflict) throw unavailable();
    const consumptionTime = currentTime();
    if (invitation.expiresAt <= consumptionTime || session.expiresAt <= consumptionTime) {
      throw unavailable();
    }
    return transferCounterPatient({
      transaction, invitation, claimant, target, now: consumptionTime, context, audit,
      mode: "STAFF_ISSUED_INVITATION", staff,
    });
  });
  return { connection, message: "Your hospital record is connected." };
}
