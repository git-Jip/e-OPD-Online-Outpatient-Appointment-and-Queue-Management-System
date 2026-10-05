import { clerkClient } from "@clerk/express";
import { clerkEnv, env } from "../config/env.js";
import { writeAuditTrail } from "./auditService.js";
import { CLAIMABLE_SHELL_USER } from "./patientMatchService.js";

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
  configured = env.NODE_ENV !== "test" && clerkEnv.isConfigured,
  createInvitation = (input) => clerkClient.invitations.createInvitation(input),
}) {
  if (!configured) {
    return { sent: false, reason: "not-configured" };
  }

  try {
    await createInvitation({
      emailAddress: email,
      notify: true,
      expiresInDays: 7,
      redirectUrl: new URL("/signup", clientOrigin).toString(),
    });
    return { sent: true };
  } catch {
    // Clerk errors may identify an existing account or echo the address.
    return { sent: false, reason: "unavailable" };
  }
}

export async function attemptPatientInvitation({
  email,
  clientOrigin,
  actorUserId,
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
        sendInvitation({ email, clientOrigin }),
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
