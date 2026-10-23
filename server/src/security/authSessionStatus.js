import { identityClient } from "./supabaseIdentity.js";
import { AppError } from "../common/utils/AppError.js";
import { revokeCurrentApplicationMfaSession } from "../services/applicationMfaService.js";

// The app session registry is authoritative for sessions revoked by e-OPD.
// Existing clinic-outage records still use legacy column names.
export async function requireActiveAuthSession({
  clerkUserId,
  clerkSessionId,
  localUserId,
  request,
  database,
  fetchSession = (id) => identityClient.sessions.getSession(id),
  revokeAssurance = revokeCurrentApplicationMfaSession,
  now = new Date(),
}) {
  if (!clerkSessionId) {
    throw new AppError("Your session is invalid or expired.", 401);
  }

  let session;
  try {
    session = await fetchSession(clerkSessionId);
  } catch (error) {
    if (error?.status !== 404 && error?.statusCode !== 404) {
      throw new AppError("Session verification is temporarily unavailable.", 503);
    }
  }
  if (session?.id === clerkSessionId && session.userId === clerkUserId &&
      session.status === "active" && Number.isFinite(session.expireAt) &&
      session.expireAt * 1000 > now.getTime()) {
    return;
  }

  if (localUserId) {
    await revokeAssurance({
      userId: localUserId,
      clerkSessionId,
      auditContext: {
        actorUserId: localUserId,
        ipAddress: request.ip,
        userAgent: request.get("user-agent")?.slice(0, 500) ?? null,
      },
      now,
    }, database);
  }
  throw new AppError("Your session is invalid or expired.", 401);
}
