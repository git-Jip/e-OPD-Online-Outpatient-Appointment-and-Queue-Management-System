import { AppError } from "../common/utils/AppError.js";
import { isLegacyPasswordAuthEnabled, supabaseAuthEnv } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { getSessionVersion, verifyAccessToken } from "../services/authService.js";
import { requiresPersonnelMfa } from "../security/mfaPolicy.js";
import { getApplicationMfaStatus, getApplicationMfaStepUpStatus } from "../services/applicationMfaService.js";
import { rememberAuthSession, supabaseIdentityId, verifySupabaseAccessToken } from "../security/supabaseIdentity.js";

export function isApplicationMfaAuthorizationEnabled() {
  return true;
}

export async function enforceSessionMfa({ authSession, user, database = prisma }) {
  const status = await getApplicationMfaStatus({
    userId: user.id, clerkSessionId: authSession.sessionId,
  }, database);
  if (requiresPersonnelMfa(user.role.code) &&
      (!status.enrolled || !status.sessionVerified)) {
    throw new AppError("Complete authenticator verification before accessing hospital tools.",
      403, { code: "PERSONNEL_MFA_REQUIRED" });
  }
  if (user.role.code === "PATIENT" && status.enrolled && !status.sessionVerified) {
    throw new AppError("Complete authenticator verification before accessing your account.",
      403, { code: "PATIENT_MFA_REQUIRED" });
  }
}

async function authenticateLegacyTestToken(req) {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) throw new AppError("Authentication is required.", 401);
  const payload = verifyAccessToken(authorization.slice(7));
  if (typeof payload === "string" || typeof payload.sub !== "string") {
    throw new AppError("Your session is invalid or expired.", 401);
  }
  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: { status: true, passwordHash: true, role: { select: { code: true, isActive: true } } },
  });
  if (!user || user.status !== "ACTIVE" || !user.role.isActive ||
      payload.sessionVersion !== getSessionVersion(user.passwordHash)) {
    throw new AppError("Your session is invalid or expired.", 401);
  }
  req.auth = { userId: payload.sub, role: user.role.code };
}

function bearerToken(req) {
  if (!req.headers.authorization?.startsWith("Bearer ")) {
    throw new AppError("Authentication is required.", 401);
  }
  return req.headers.authorization.slice(7);
}

function requireActiveUser(user) {
  if (!user || user.status !== "ACTIVE" || !user.role.isActive) {
    throw new AppError("Your account is unavailable or has not been linked to e-OPD.", 401);
  }
}

function setRequestIdentity(req, identity, user) {
  req.auth = {
    userId: user.id, role: user.role.code, email: user.email,
    authUserId: identity.user.id, authSessionId: identity.sessionId,
    authenticatedAt: identity.authenticatedAt,
    // Existing workflows still use legacy column names until their schema is renamed.
    clerkUserId: identity.user.id, clerkSessionId: identity.sessionId,
  };
}

async function findIdentityUser(database, identity) {
  const user = await database.user.findUnique({
    where: { firebaseUid: supabaseIdentityId(identity.user.id) },
    select: { id: true, email: true, status: true,
      role: { select: { code: true, isActive: true } } },
  });
  requireActiveUser(user);
  return user;
}

export function createAuthenticate({
  database = prisma, authConfigured = supabaseAuthEnv.isConfigured,
  legacyEnabled = isLegacyPasswordAuthEnabled,
  verifyIdentity = verifySupabaseAccessToken, rememberSession = rememberAuthSession,
} = {}) {
  return async function authenticateMiddleware(req, _res, next) {
    if (legacyEnabled()) {
      await authenticateLegacyTestToken(req); next(); return;
    }
    if (!authConfigured) throw new AppError("Supabase authentication is not configured.", 503);
    const identity = await verifyIdentity(bearerToken(req));
    const user = await findIdentityUser(database, identity);
    await rememberSession(identity, user.id, database);
    await enforceSessionMfa({ authSession: identity, user, database });
    setRequestIdentity(req, identity, user);
    next();
  };
}
export const authenticate = createAuthenticate();

export function createAuthenticateMfaIdentity({
  database = prisma, authConfigured = supabaseAuthEnv.isConfigured,
  legacyEnabled = isLegacyPasswordAuthEnabled,
  verifyIdentity = verifySupabaseAccessToken, rememberSession = rememberAuthSession,
} = {}) {
  return async function authenticateMfaIdentityMiddleware(req, _res, next) {
    if (legacyEnabled() || !authConfigured) {
      throw new AppError("Supabase authentication is not configured.", 503);
    }
    const identity = await verifyIdentity(bearerToken(req));
    const user = await findIdentityUser(database, identity);
    await rememberSession(identity, user.id, database);
    setRequestIdentity(req, identity, user);
    next();
  };
}
export const authenticateMfaIdentity = createAuthenticateMfaIdentity();

const recentFirstFactorMs = 10 * 60 * 1000;
export function getRoleReverificationPreset(role) {
  return role === "PATIENT" ? "strict" : "strict_mfa";
}
export function enforceStrictReverification(auth, res, next) {
  const age = Date.now() - new Date(auth?.authenticatedAt ?? 0).getTime();
  if (!Number.isFinite(age) || age < 0 || age > recentFirstFactorMs) {
    return res.status(403).json({
      message: "Sign in again before this sensitive action.",
      details: { code: "FIRST_FACTOR_REAUTH_REQUIRED" },
    });
  }
  next();
}
export function enforceRoleReverification(auth, _role, res, next) {
  return enforceStrictReverification(auth, res, next);
}
export function createRequireReverification({
  database = prisma, legacyEnabled = isLegacyPasswordAuthEnabled,
} = {}) {
  return async function requireReverificationMiddleware(req, res, next) {
    if (legacyEnabled()) { next(); return; }
    if (!req.auth?.authSessionId || !req.auth?.userId) {
      throw new AppError("Authentication is required.", 401);
    }
    const status = await getApplicationMfaStepUpStatus({
      userId: req.auth.userId, clerkSessionId: req.auth.authSessionId,
    }, database);
    const firstFactorRequired = req.auth.role !== "PATIENT" || !status.enrolled;
    if (firstFactorRequired) {
      const age = Date.now() - new Date(req.auth.authenticatedAt ?? 0).getTime();
      if (!Number.isFinite(age) || age < 0 || age > recentFirstFactorMs) {
        return res.status(403).json({
          message: "Sign in again before this sensitive action.",
          details: { code: "FIRST_FACTOR_REAUTH_REQUIRED" },
        });
      }
    }
    if ((requiresPersonnelMfa(req.auth.role) || status.enrolled) &&
        (!status.enrolled || !status.recentlySteppedUp)) {
      throw new AppError("Verify your authenticator again before this action.",
        403, { code: "APPLICATION_MFA_STEP_UP_REQUIRED" });
    }
    next();
  };
}
export const requireReverification = createRequireReverification();

export function createRequireProfileReverification(options = {}) {
  const requireRecentProof = createRequireReverification(options);
  const legacyEnabled = options.legacyEnabled ?? isLegacyPasswordAuthEnabled;
  return async function requireProfileReverificationMiddleware(req, res, next) {
    if (!req.auth?.userId) throw new AppError("Authentication is required.", 401);
    if (legacyEnabled()) { next(); return; }
    if (!req.auth.authSessionId) throw new AppError("Authentication is required.", 401);
    // Field validation rejects missing/non-string email in the profile controller.
    if (typeof req.body?.email !== "string") { next(); return; }
    const email = req.body.email.trim().toLowerCase();
    if (typeof req.auth.email === "string" && email === req.auth.email.trim().toLowerCase()) {
      next(); return;
    }
    return requireRecentProof(req, res, next);
  };
}
export const requireProfileReverification = createRequireProfileReverification();

export function authorizeRoles(...allowedRoles) {
  return (req, _res, next) => {
    if (!allowedRoles.includes(req.auth.role)) {
      throw new AppError("You do not have permission to access this page.", 403);
    }
    next();
  };
}
export function authorizePermission(permissionCode) {
  return async (req, _res, next) => {
    const granted = await prisma.rolePermission.findFirst({
      where: {
        role: { code: req.auth.role, isActive: true },
        permission: { code: permissionCode },
      },
      select: { roleId: true },
    });
    if (!granted) {
      throw new AppError("Your role does not have permission to perform this action.", 403);
    }
    next();
  };
}
export async function requireCompletePatientProfile(req, _res, next) {
  if (req.auth.role !== "PATIENT") { next(); return; }
  const patient = await prisma.patient.findUnique({
    where: { userId: req.auth.userId }, select: { id: true },
  });
  if (!patient) throw new AppError("Complete your patient profile before continuing.", 403);
  next();
}
