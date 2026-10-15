import { clerkClient } from "@clerk/express";
import { AppError } from "../common/utils/AppError.js";
import { revokeCurrentApplicationMfaSession } from "../services/applicationMfaService.js";

// A signed Clerk JWT can remain cryptographically valid after the underlying
// session is revoked. Check its live state before accepting app MFA assurance.
export async function requireActiveClerkSession({
  clerkUserId,
  clerkSessionId,
  localUserId,
  request,
  database,
  fetchSession = (id) => clerkClient.sessions.getSession(id),
  revokeAssurance = revokeCurrentApplicationMfaSession,
  now = new Date(),
}) {
  if (!clerkSessionId) {
    throw new AppError("Your Clerk session is invalid or expired.", 401);
  }

  let session;
  try {
    session = await fetchSession(clerkSessionId);
  } catch (error) {
    if (error?.status !== 404 && error?.statusCode !== 404) {
      throw new AppError("Clerk session verification is temporarily unavailable.", 503);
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
  throw new AppError("Your Clerk session is invalid or expired.", 401);
}
