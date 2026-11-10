import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import rateLimit from "express-rate-limit";
import {
  supabaseSync,
  currentUser,
  forgotPassword,
  logIn,
  passwordLogin,
  setupInvitedPersonnelPassword,
  signUp,
  updatePassword,
} from "../controllers/authController.js";
import { isLegacyPasswordAuthEnabled, supabaseAuthEnv } from "../config/env.js";
import {
  authenticate, authenticateMfaIdentity, requirePersonnelMfaRole, requirePersonnelPasswordSetupComplete,
  requireReverification,
} from "../middleware/auth.js";
import {
  mfaConfirm,
  mfaEnroll,
  mfaRecover,
  mfaRevoke,
  mfaStatus,
  mfaStepUp,
  mfaVerify,
} from "../controllers/applicationMfaController.js";
import { AppError } from "../common/utils/AppError.js";
import { prisma } from "../config/prisma.js";
import { limitApplicationMfaAttempts } from "../security/applicationMfaAttemptBudget.js";
import { requestAuditContext, writeAuditTrail } from "../services/auditService.js";

const attemptLimitOptions = {
  windowMs: 15 * 60 * 1000,
  limit: 50,
  standardHeaders: "draft-8",
  legacyHeaders: false,
};
const authLimiter = rateLimit({
  ...attemptLimitOptions,
  message: {
    message: "Too many sign-in requests. Please wait a few minutes and try again.",
    details: { code: "AUTH_ATTEMPT_LIMIT" },
  },
});
// Synchronizing a verified session is not a new password attempt. Keep a
// separate pre-authentication budget for failures without counting successful
// account checks on reload, token refresh, or authenticator completion.
export const sessionSyncLimiter = rateLimit({
  ...attemptLimitOptions,
  skipSuccessfulRequests: true,
  handler(req, res, _next, options) {
    const resetAt = req.rateLimit.resetTime?.getTime() ?? Date.now() + attemptLimitOptions.windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));
    res.status(options.statusCode).json({
      message: "Account access is temporarily busy. Please try again shortly.",
      details: { code: "AUTH_SYNC_LIMIT", retryAfterSeconds },
    });
  },
});
const mfaRequestLimiter = rateLimit({
  ...attemptLimitOptions,
  message: {
    message: "Too many authenticator requests. Please wait a few minutes and try again.",
    details: { code: "MFA_REQUEST_LIMIT" },
  },
});

export const authRouter = Router();

// Session reads must not consume the credential-attempt budget.
if (isLegacyPasswordAuthEnabled()) {
  authRouter.post("/signup", authLimiter, signUp);
  authRouter.post("/login", authLimiter, logIn);
  authRouter.post("/forgot-password", authLimiter, forgotPassword);
  authRouter.post("/reset-password", authLimiter, updatePassword);
}
authRouter.post("/password-login", authLimiter, passwordLogin);
authRouter.post("/supabase/sync", sessionSyncLimiter, supabaseSync);
authRouter.post("/personnel/setup-password", authLimiter, authenticateMfaIdentity,
  setupInvitedPersonnelPassword);
authRouter.get("/me", authenticate, currentUser);
authRouter.post("/session/revoke", authenticateMfaIdentity, async (req, res) => {
  await prisma.$transaction(async transaction => {
    const result = await transaction.userAuthSession.updateMany({
    where: { id: req.auth.authSessionId, userId: req.auth.userId, revokedAt: null },
    data: { revokedAt: new Date() },
    });
    if (result.count) await writeAuditTrail({ ...requestAuditContext(req), database: transaction,
      action: "AUTH_SIGNED_OUT", entityType: "USER", entityId: req.auth.userId });
  });
  res.json({ revoked: true });
});
authRouter.post("/sessions/revoke-all", authenticateMfaIdentity, async (req, res) => {
  const result = await prisma.$transaction(async transaction => {
    const result = await transaction.userAuthSession.updateMany({
    where: { userId: req.auth.userId, revokedAt: null },
    data: { revokedAt: new Date() },
    });
    if (result.count) await writeAuditTrail({ ...requestAuditContext(req), database: transaction,
      action: "AUTH_ALL_SESSIONS_REVOKED", entityType: "USER", entityId: req.auth.userId, newValues: { revokedCount: result.count } });
    return result;
  });
  res.json({ revoked: result.count });
});
authRouter.get("/sessions", authenticate, async (req, res) => {
  const sessions = await prisma.userAuthSession.findMany({
    where: { userId: req.auth.userId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, lastSeenAt: true, createdAt: true },
  });
  res.json({ sessions: sessions.map((session) => ({
    ...session, current: session.id === req.auth.authSessionId,
  })) });
});
authRouter.post("/sessions/:id/revoke", authenticate, requireReverification, async (req, res) => {
  if (!/^[0-9a-f-]{36}$/i.test(req.params.id) || req.params.id === req.auth.authSessionId) {
    throw new AppError("Choose another active session to revoke.", 400);
  }
  const result = await prisma.$transaction(async transaction => {
    const result = await transaction.userAuthSession.updateMany({
    where: { id: req.params.id, userId: req.auth.userId, revokedAt: null },
    data: { revokedAt: new Date() },
    });
    if (result.count) await writeAuditTrail({ ...requestAuditContext(req), database: transaction,
      action: "AUTH_SESSION_REVOKED", entityType: "USER", entityId: req.auth.userId, newValues: { revokedCount: result.count } });
    return result;
  });
  if (!result.count) throw new AppError("Session not found.", 404);
  res.json({ revoked: true });
});
// Keep the local proof isolated from the production release switch.
function isLoopback(address) {
  return address === "127.0.0.1" || address === "::1" ||
    address === "::ffff:127.0.0.1";
}

export function isLocalApplicationMfaProbeEnabled(req, config = process.env) {
  if (config.NODE_ENV === "production" ||
      config.EOPD_APPLICATION_MFA_RELEASE !== "enabled" ||
      config.EOPD_APPLICATION_MFA_LOCAL_PROBE !== "enabled" ||
      !isLoopback(req.socket?.localAddress) ||
      !isLoopback(req.socket?.remoteAddress)) return false;

  const expected = config.EOPD_APPLICATION_MFA_PROBE_TOKEN;
  const supplied = req.get("x-eopd-mfa-probe-token");
  if (typeof expected !== "string" || !/^[A-Za-z0-9_-]{32,}$/.test(expected) ||
      typeof supplied !== "string" || !/^[A-Za-z0-9_-]+$/.test(supplied) ||
      supplied.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}

export function isApplicationMfaRouteAvailable(req, config = process.env) {
  if (config.NODE_ENV !== "test" && supabaseAuthEnv.isConfigured) return true;
  if (config.NODE_ENV === "production") {
    return config.EOPD_APPLICATION_MFA_RELEASE === "enabled" &&
      config.EOPD_APPLICATION_MFA_LOCAL_PROBE !== "enabled" &&
      !config.EOPD_APPLICATION_MFA_PROBE_TOKEN;
  }
  return isLocalApplicationMfaProbeEnabled(req, config);
}

authRouter.use("/mfa", (req, _res, next) => {
  if (isApplicationMfaRouteAvailable(req)) return next();
  next(new AppError("Authenticator setup is not available yet.", 503));
});
authRouter.get("/mfa/status", authenticateMfaIdentity, requirePersonnelMfaRole, mfaStatus);
authRouter.post("/mfa/revoke", mfaRequestLimiter, authenticateMfaIdentity, requirePersonnelMfaRole, mfaRevoke);
authRouter.post("/mfa/enroll", mfaRequestLimiter, authenticateMfaIdentity,
  requirePersonnelMfaRole, requirePersonnelPasswordSetupComplete, limitApplicationMfaAttempts, mfaEnroll);
authRouter.post("/mfa/confirm", mfaRequestLimiter, authenticateMfaIdentity,
  requirePersonnelMfaRole, requirePersonnelPasswordSetupComplete, limitApplicationMfaAttempts, mfaConfirm);
authRouter.post("/mfa/verify", mfaRequestLimiter, authenticateMfaIdentity,
  requirePersonnelMfaRole, requirePersonnelPasswordSetupComplete, limitApplicationMfaAttempts, mfaVerify);
authRouter.post("/mfa/recover", mfaRequestLimiter, authenticateMfaIdentity,
  requirePersonnelMfaRole, requirePersonnelPasswordSetupComplete, limitApplicationMfaAttempts, mfaRecover);
authRouter.post("/mfa/step-up", mfaRequestLimiter, authenticateMfaIdentity,
  requirePersonnelMfaRole, requirePersonnelPasswordSetupComplete, limitApplicationMfaAttempts, mfaStepUp);
