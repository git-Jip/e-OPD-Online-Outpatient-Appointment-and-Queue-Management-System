import { getAuth } from "@clerk/express";
import { reverificationError } from "@clerk/shared/authorization-errors";
import { AppError } from "../common/utils/AppError.js";
import {
  clerkEnv,
  isLegacyPasswordAuthEnabled,
} from "../config/env.js";
import { prisma } from "../config/prisma.js";
import {
  getSessionVersion,
  verifyAccessToken,
} from "../services/authService.js";
import {
  hasVerifiedSecondFactor,
  requiresPersonnelMfa,
} from "../security/mfaPolicy.js";
import {
  getApplicationMfaStatus,
  getApplicationMfaStepUpStatus,
} from "../services/applicationMfaService.js";
import { requireActiveClerkSession } from "../security/clerkSessionStatus.js";
import { markCurrentClerkFactor, markRecentClerkFactor } from "../security/offlineMfaAssurance.js";

const clerkIdentityPrefix = "clerk:";

export function enforcePersonnelMfa(auth, role) {
  if (!requiresPersonnelMfa(role) || hasVerifiedSecondFactor(auth)) {
    return;
  }

  throw new AppError(
    "Complete authenticator verification before accessing hospital tools.",
    403,
    { code: "PERSONNEL_MFA_REQUIRED" },
  );
}

export function isApplicationMfaAuthorizationEnabled() {
  return process.env.EOPD_APPLICATION_MFA_RELEASE === "enabled";
}

export async function enforceSessionMfa({
  clerkAuth,
  user,
  database = prisma,
  applicationMfaEnabled = isApplicationMfaAuthorizationEnabled(),
}) {
  if (!applicationMfaEnabled) {
    enforcePersonnelMfa(clerkAuth, user.role.code);
    return;
  }

  const status = await getApplicationMfaStatus({
    userId: user.id,
    clerkSessionId: clerkAuth.sessionId,
  }, database);
  if (requiresPersonnelMfa(user.role.code) &&
      (!status.enrolled || !status.sessionVerified)) {
    throw new AppError(
      "Complete authenticator verification before accessing hospital tools.",
      403,
      { code: "PERSONNEL_MFA_REQUIRED" },
    );
  }
  if (user.role.code === "PATIENT" && status.enrolled && !status.sessionVerified) {
    throw new AppError(
      "Complete authenticator verification before accessing your account.",
      403,
      { code: "PATIENT_MFA_REQUIRED" },
    );
  }
}

async function authenticateLegacyTestToken(req) {
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    throw new AppError("Authentication is required.", 401);
  }

  const token = authorization.slice(7);
  const payload = verifyAccessToken(token);
  if (typeof payload === "string" || typeof payload.sub !== "string") {
    throw new AppError("Your session is invalid or expired.", 401);
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: {
      status: true,
      passwordHash: true,
      role: {
        select: {
          code: true,
          isActive: true,
        },
      },
    },
  });
  if (!user || user.status !== "ACTIVE" || !user.role.isActive) {
    throw new AppError("Your account is unavailable.", 401);
  }
  if (payload.sessionVersion !== getSessionVersion(user.passwordHash)) {
    throw new AppError("Your session is invalid or expired.", 401);
  }

  req.auth = {
    userId: payload.sub,
    role: user.role.code,
  };
}

export function createAuthenticate({
  getClerkAuth = getAuth,
  database = prisma,
  clerkConfigured = clerkEnv.isConfigured,
  legacyEnabled = isLegacyPasswordAuthEnabled,
  applicationMfaEnabled = isApplicationMfaAuthorizationEnabled,
  verifyClerkSession = requireActiveClerkSession,
} = {}) {
  return async function authenticateMiddleware(req, _res, next) {
    if (legacyEnabled()) {
      await authenticateLegacyTestToken(req);
      next();
      return;
    }

    if (!clerkConfigured) {
      throw new AppError("Clerk authentication is not configured.", 503);
    }

    if (!req.headers.authorization?.startsWith("Bearer ")) {
      throw new AppError("Authentication is required.", 401);
    }

    const clerkAuth = getClerkAuth(req, { acceptsToken: "session_token" });
    if (!clerkAuth.isAuthenticated || !clerkAuth.userId) {
      throw new AppError("Your Clerk session is invalid or expired.", 401);
    }
    if (applicationMfaEnabled() && !clerkAuth.sessionId) {
      throw new AppError("Your Clerk session is invalid or expired.", 401);
    }

    const user = await database.user.findUnique({
      where: { firebaseUid: `${clerkIdentityPrefix}${clerkAuth.userId}` },
      select: {
        id: true,
        status: true,
        role: {
          select: {
            code: true,
            isActive: true,
          },
        },
      },
    });

    if (!user || user.status !== "ACTIVE" || !user.role.isActive) {
      throw new AppError(
        "Your account is unavailable or has not been linked to e-OPD.",
        401,
      );
    }

    const useApplicationMfa = applicationMfaEnabled();
    if (useApplicationMfa) {
      await verifyClerkSession({
        clerkUserId: clerkAuth.userId,
        clerkSessionId: clerkAuth.sessionId,
        localUserId: user.id,
        request: req,
        database,
      });
    }
    await enforceSessionMfa({
      clerkAuth,
      user,
      database,
      applicationMfaEnabled: useApplicationMfa,
    });

    // Keep Clerk's callable auth accessor intact for downstream checks.
    Object.assign(req.auth, {
      clerkUserId: clerkAuth.userId,
      clerkSessionId: clerkAuth.sessionId,
      userId: user.id,
      role: user.role.code,
    });
    if (!useApplicationMfa && requiresPersonnelMfa(user.role.code)) {
      // enforceSessionMfa has just verified this Clerk session's second factor.
      markCurrentClerkFactor(req.auth, clerkAuth.sessionId);
    }

    next();
  };
}

export const authenticate = createAuthenticate();

async function findMfaLinkedUser(clerkUserId) {
  return prisma.user.findUnique({
    where: { firebaseUid: `${clerkIdentityPrefix}${clerkUserId}` },
    select: {
      id: true,
      email: true,
      status: true,
      role: { select: { code: true, isActive: true } },
    },
  });
}

// The injectable lookup keeps HTTP boundary tests independent of a live Clerk
// tenant and patient database. Production always uses Clerk's getAuth.
export function createAuthenticateMfaIdentity({
  getClerkAuth = getAuth,
  findLinkedUser = findMfaLinkedUser,
  clerkConfigured = clerkEnv.isConfigured,
  legacyEnabled = isLegacyPasswordAuthEnabled,
  verifyClerkSession = requireActiveClerkSession,
} = {}) {
  return async function authenticateMfaIdentityMiddleware(req, _res, next) {
    if (legacyEnabled() || !clerkConfigured) {
      throw new AppError("Clerk authentication is not configured.", 503);
    }
    if (!req.headers.authorization?.startsWith("Bearer ")) {
      throw new AppError("Authentication is required.", 401);
    }
    const clerkAuth = getClerkAuth(req, { acceptsToken: "session_token" });
    if (!clerkAuth.isAuthenticated || !clerkAuth.userId || !clerkAuth.sessionId) {
      throw new AppError("Your Clerk session is invalid or expired.", 401);
    }
    const user = await findLinkedUser(clerkAuth.userId);
    if (!user || user.status !== "ACTIVE" || !user.role.isActive) {
      throw new AppError("Your account is unavailable or has not been linked to e-OPD.", 401);
    }
    await verifyClerkSession({
      clerkUserId: clerkAuth.userId,
      clerkSessionId: clerkAuth.sessionId,
      localUserId: user.id,
      request: req,
    });
    Object.assign(req.auth, {
      clerkUserId: clerkAuth.userId,
      clerkSessionId: clerkAuth.sessionId,
      userId: user.id,
      email: user.email,
      role: user.role.code,
    });
    next();
  };
}

// Enrollment and challenge routes need a valid Clerk first factor even while
// the normal personnel middleware blocks access to the rest of the API.
export const authenticateMfaIdentity = createAuthenticateMfaIdentity();

export function enforceStrictReverification(auth, res, next) {
  if (!auth.has({ reverification: "strict_mfa" })) {
    return res.status(403).json(reverificationError("strict_mfa"));
  }

  next();
}

export function getRoleReverificationPreset(role) {
  return role === "PATIENT" ? "strict" : "strict_mfa";
}

export function enforceRoleReverification(auth, role, res, next, onVerified = () => {}) {
  const reverification = getRoleReverificationPreset(role);
  if (!auth.has({ reverification })) {
    return res.status(403).json(reverificationError(reverification));
  }

  onVerified();
  next();
}

const recentFirstFactor = { afterMinutes: 10, level: "first_factor" };

export function createRequireReverification({
  getClerkAuth = getAuth,
  database = prisma,
  legacyEnabled = isLegacyPasswordAuthEnabled,
  applicationMfaEnabled = isApplicationMfaAuthorizationEnabled,
} = {}) {
  return async function requireReverificationMiddleware(req, res, next) {
    if (legacyEnabled()) {
      next();
      return;
    }

    const clerkAuth = getClerkAuth(req, { acceptsToken: "session_token" });
    if (!clerkAuth.isAuthenticated || !clerkAuth.userId || !clerkAuth.sessionId ||
        clerkAuth.userId !== req.auth.clerkUserId ||
        clerkAuth.sessionId !== req.auth.clerkSessionId) {
      throw new AppError("Authentication is required.", 401);
    }

    if (!applicationMfaEnabled()) {
      return enforceRoleReverification(clerkAuth, req.auth.role, res, next, () => {
        if (requiresPersonnelMfa(req.auth.role)) markRecentClerkFactor(req.auth, clerkAuth.sessionId);
      });
    }

    const status = await getApplicationMfaStepUpStatus({
      userId: req.auth.userId,
      clerkSessionId: clerkAuth.sessionId,
    }, database);
    // Clerk's old strict_mfa required both factors for personnel. Its strict
    // preset required a recent second factor when a patient had one, otherwise
    // a recent first factor. Preserve those role-specific requirements.
    const firstFactorRequired = req.auth.role !== "PATIENT" || !status.enrolled;
    if (firstFactorRequired &&
        (typeof clerkAuth.has !== "function" ||
          !clerkAuth.has({ reverification: recentFirstFactor }))) {
      return res.status(403).json(reverificationError(recentFirstFactor));
    }
    if (requiresPersonnelMfa(req.auth.role) &&
        (!status.enrolled || !status.recentlySteppedUp)) {
      throw new AppError("Verify your authenticator again before this action.", 403,
        { code: "APPLICATION_MFA_STEP_UP_REQUIRED" });
    }
    if (req.auth.role === "PATIENT" && status.enrolled &&
        !status.recentlySteppedUp) {
      throw new AppError("Verify your authenticator again before this action.", 403,
        { code: "APPLICATION_MFA_STEP_UP_REQUIRED" });
    }
    next();
  };
}

export const requireReverification = createRequireReverification();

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
        role: {
          code: req.auth.role,
          isActive: true,
        },
        permission: {
          code: permissionCode,
        },
      },
      select: { roleId: true },
    });

    if (!granted) {
      throw new AppError(
        "Your role does not have permission to perform this action.",
        403,
      );
    }

    next();
  };
}

export async function requireCompletePatientProfile(req, _res, next) {
  if (req.auth.role !== "PATIENT") {
    next();
    return;
  }

  const patient = await prisma.patient.findUnique({
    where: { userId: req.auth.userId },
    select: { id: true },
  });

  if (!patient) {
    throw new AppError("Complete your patient profile before continuing.", 403);
  }

  next();
}
