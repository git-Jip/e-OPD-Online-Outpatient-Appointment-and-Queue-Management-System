import { identityClient } from "../security/supabaseIdentity.js";
import { supabaseAuthEnv, env } from "../config/env.js";
import { writeAuditTrail } from "./auditService.js";
import { CLAIMABLE_SHELL_USER } from "./patientMatchService.js";
import { prisma } from "../config/prisma.js";
import { lockUserForUpdate, runSerializableTransaction } from "../common/utils/transaction.js";

const invitationLifetimeMs = 24 * 60 * 60 * 1000;
const providerIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isInvitationEligibleUser(user) {
  return Boolean(
    user &&
      user.accountOrigin === CLAIMABLE_SHELL_USER.accountOrigin &&
      user.firebaseUid === CLAIMABLE_SHELL_USER.firebaseUid &&
      user.status === CLAIMABLE_SHELL_USER.status &&
      user.deletedAt === CLAIMABLE_SHELL_USER.deletedAt &&
      user.role?.code === CLAIMABLE_SHELL_USER.role.code,
  );
}

export async function sendPatientInvitation({
  email,
  clientOrigin,
  actorUserId,
  patientId,
  appointmentId,
  expectedAuthUserId = null,
  configured = env.NODE_ENV !== "test" && supabaseAuthEnv.isAdminConfigured,
  createInvitation = (input) => identityClient.invitations.createInvitation(input),
  database = prisma,
  currentTime = () => new Date(),
}) {
  if (!configured) {
    return { sent: false, reason: "not-configured" };
  }

  try {
    const invitedEmail = email?.trim().toLowerCase();
    if (!invitedEmail || !actorUserId || !patientId || !appointmentId) {
      return { sent: false, reason: "unavailable" };
    }
    const invitedUser = await createInvitation({
      emailAddress: invitedEmail,
      notify: true,
      redirectUrl: new URL("/auth/complete?mode=invitation", clientOrigin).toString(),
    });
    if (!providerIdPattern.test(invitedUser?.id ?? "") ||
        (expectedAuthUserId && invitedUser.id !== expectedAuthUserId) ||
        invitedUser.email?.trim().toLowerCase() !== invitedEmail) {
      return { sent: false, reason: "unavailable" };
    }
    await runSerializableTransaction(database, async (transaction) => {
      await lockUserForUpdate(transaction, actorUserId);
      await transaction.$queryRaw`
        SELECT "id" FROM "PatientProfile" WHERE "id" = ${patientId}::uuid FOR UPDATE
      `;
      const target = await transaction.patient.findUnique({
        where: { id: patientId }, include: { user: { include: { role: true } } },
      });
      const staff = await transaction.user.findUnique({
        where: { id: actorUserId }, include: { role: true, opdStaff: true },
      });
      const permission = staff && await transaction.rolePermission.findFirst({
        where: { roleId: staff.roleId, permission: { code: "PATIENT_RECORD_CLAIM_REVIEW" } },
        select: { roleId: true },
      });
      const appointment = await transaction.appointment.findUnique({ where: { id: appointmentId } });
      if (!target || !isInvitationEligibleUser(target.user) || !target.user.role.isActive ||
          !staff || staff.status !== "ACTIVE" || staff.deletedAt ||
          staff.role.code !== "OPD_STAFF" || !staff.role.isActive || !staff.opdStaff?.isActive || !permission ||
          !appointment || appointment.patientId !== patientId ||
          appointment.bookedById !== actorUserId || appointment.source !== "WALK_IN" ||
          (appointment.patientInvitationEmail && appointment.patientInvitationEmail !== invitedEmail) ||
          await transaction.patientRecordAccess.findUnique({ where: { patientId } }) ||
          await transaction.archive.findFirst({ where: { entityType: "PATIENT", entityId: patientId, restoredAt: null } })) {
        throw new Error("Invitation binding is unavailable.");
      }
      const now = currentTime();
      const existing = await transaction.patientInvitation.findUnique({
        where: { authUserId: invitedUser.id },
      });
      const otherBinding = await transaction.patientInvitation.findFirst({
        where: { targetPatientId: patientId, authUserId: { not: invitedUser.id } }, select: { id: true },
      });
      if (otherBinding || (expectedAuthUserId && !existing)) {
        throw new Error("Invitation binding is unavailable.");
      }
      const authority = {
        issuedByUserId: actorUserId, appointmentId,
        expiresAt: new Date(now.getTime() + invitationLifetimeMs),
      };
      if (existing) {
        // The provider can re-invite an unconfirmed identity. Refresh only its
        // original exact record and email; consumed/revoked authority stays final.
        // Keep createdAt so a later re-invite cannot erase claim refusals.
        await transaction.$queryRaw`
          SELECT "id" FROM "PatientInvitation" WHERE "id" = ${existing.id}::uuid FOR UPDATE
        `;
        const refreshed = await transaction.patientInvitation.updateMany({
          where: {
            id: existing.id, authUserId: invitedUser.id, invitedEmail,
            targetPatientId: patientId, consumedAt: null, revokedAt: null,
          },
          data: authority,
        });
        if (refreshed.count !== 1) throw new Error("Invitation binding is unavailable.");
      } else {
        await transaction.patientInvitation.create({ data: {
          authUserId: invitedUser.id, invitedEmail, targetPatientId: patientId,
          ...authority, createdAt: now,
        } });
      }
    });
    return { sent: true };
  } catch {
    // Provider errors may identify an existing account or echo the address.
    return { sent: false, reason: "unavailable" };
  }
}

export async function attemptPatientInvitation({
  email,
  clientOrigin,
  actorUserId,
  patientId,
  appointmentId,
  eligible,
  sendInvitation = sendPatientInvitation,
  writeAudit = writeAuditTrail,
  timeoutMs = 5000,
}) {
  let invitation;
  if (!eligible) {
    invitation = { sent: false, reason: "ineligible" };
  } else {
    let timeoutId;
    try {
      invitation = await Promise.race([
        sendInvitation({ email, clientOrigin, actorUserId, patientId, appointmentId }),
        new Promise((resolve) => {
          timeoutId = setTimeout(
            () => resolve({ sent: false, reason: "outcome-unknown" }),
            timeoutMs,
          );
        }),
      ]);
    } catch {
      invitation = { sent: false, reason: "unavailable" };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  try {
    await writeAudit({
      actorUserId,
      action: "PATIENT_INVITATION_ATTEMPT",
      entityType: "APPOINTMENT",
      entityId: appointmentId,
      newValues: {
        outcome: invitation.sent
          ? "accepted"
          : invitation.reason === "outcome-unknown"
            ? "unknown"
            : "failed",
        reasonCode: invitation.reason ?? null,
      },
    });
  } catch {
    // A visit is already committed. Never log an error that may contain email.
    console.warn("Patient invitation audit could not be recorded.");
  }

  return {
    invitationSent: invitation.sent,
    ...(!invitation.sent && { invitationError: invitation.reason }),
  };
}
