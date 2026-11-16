import { AppError } from "../common/utils/AppError.js";
import { isLegacyPasswordAuthEnabled, supabaseAuthEnv } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { getSessionVersion, verifyAccessToken } from "../services/authService.js";
import { requiresPersonnelMfa } from "../security/mfaPolicy.js";
import { getApplicationMfaStatus } from "../services/applicationMfaService.js";
import { rememberAuthSession, supabaseIdentityId, verifySupabaseAccessToken } from "../security/supabaseIdentity.js";
import { assertFreshRestoreAuthentication, assertHospitalRecoveryRole } from "../services/hospitalRecoveryState.js";

export function isApplicationMfaAuthorizationEnabled() {
  return true;
}

export function enforcePersonnelPasswordSetup(user) {
  if (user.role.code !== "PATIENT" && user.personnelPasswordSetupRequired) {
    throw new AppError("Create your personnel password before accessing hospital tools.",
      403, { code: "PERSONNEL_PASSWORD_SETUP_REQUIRED" });
  }
}

export async function enforceSessionMfa({ authSession, user, database = prisma }) {
  if (!requiresPersonnelMfa(user.role.code)) return;
  const status = await getApplicationMfaStatus({
    userId: user.id, clerkSessionId: authSession.sessionId,
  }, database);
  if (!status.enrolled || !status.sessionVerified) {
    throw new AppError("Complete authenticator verification before accessing hospital tools.",
      403, { code: "PERSONNEL_MFA_REQUIRED" });
  }
}

export function requirePersonnelMfaRole(req, _res, next) {
  if (!requiresPersonnelMfa(req.auth.role)) {
    throw new AppError("Authenticator access is available only to hospital personnel.",
      403, { code: "PERSONNEL_ONLY_MFA" });
  }
  next();
}

async function authenticateLegacyTestToken(req) {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) throw new AppError("Authentication is required.", 401);
  const payload = verifyAccessToken(authorization.slice(7));
  await assertFreshRestoreAuthentication(new Date(Number(payload.iat) * 1000));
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
  await assertHospitalRecoveryRole(user.role.code);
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
    authIdentityEmail: identity.user.email,
    authIdentityEmailConfirmedAt: identity.user.email_confirmed_at,
    authenticatedAt: identity.authenticatedAt,
    personnelPasswordSetupRequired: user.personnelPasswordSetupRequired,
    // Existing workflows still use legacy column names until their schema is renamed.
    clerkUserId: identity.user.id, clerkSessionId: identity.sessionId,
  };
}

async function findIdentityUser(database, identity) {
  const user = await database.user.findUnique({
    where: { firebaseUid: supabaseIdentityId(identity.user.id) },
    select: { id: true, email: true, status: true,
      personnelPasswordSetupRequired: true,
      role: { select: { code: true, isActive: true } } },
  });
  requireActiveUser(user);
  await assertHospitalRecoveryRole(user.role.code);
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
    // Identity attribution precedes the MFA gate, but next() still runs only
    // after that gate succeeds. Denied actions can identify the verified actor.
    setRequestIdentity(req, identity, user);
    await rememberSession(identity, user.id, database);
    enforcePersonnelPasswordSetup(user);
    await enforceSessionMfa({ authSession: identity, user, database });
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

export function requirePersonnelPasswordSetupComplete(req, _res, next) {
  enforcePersonnelPasswordSetup({
    role: { code: req.auth.role },
    personnelPasswordSetupRequired: req.auth.personnelPasswordSetupRequired,
  });
  next();
}

export function createRequireReverification({
  database = prisma, legacyEnabled = isLegacyPasswordAuthEnabled,
} = {}) {
  return async function requireReverificationMiddleware(req, _res, next) {
    if (legacyEnabled()) { next(); return; }
    if (!req.auth?.authSessionId || !req.auth?.userId) {
      throw new AppError("Authentication is required.", 401);
    }
    // Reuse the assurance established at sign-in without a second action code.
    await enforceSessionMfa({
      authSession: { sessionId: req.auth.authSessionId },
      user: { id: req.auth.userId, role: { code: req.auth.role } },
      database,
    });
    next();
  };
}
export const requireReverification = createRequireReverification();

export function createRequireProfileReverification(options = {}) {
  return createRequireReverification(options);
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
