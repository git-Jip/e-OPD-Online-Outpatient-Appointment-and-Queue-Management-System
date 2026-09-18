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

export async function authenticate(req, _res, next) {
  if (isLegacyPasswordAuthEnabled()) {
    await authenticateLegacyTestToken(req);
    next();
    return;
  }

  if (!clerkEnv.isConfigured) {
    throw new AppError("Clerk authentication is not configured.", 503);
  }

  if (!req.headers.authorization?.startsWith("Bearer ")) {
    throw new AppError("Authentication is required.", 401);
  }

  const clerkAuth = getAuth(req, { acceptsToken: "session_token" });
  if (!clerkAuth.isAuthenticated || !clerkAuth.userId) {
    throw new AppError("Your Clerk session is invalid or expired.", 401);
  }

  const user = await prisma.user.findUnique({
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

  enforcePersonnelMfa(clerkAuth, user.role.code);

  // Clerk stores a callable auth accessor on req.auth. Keep it intact so
  // downstream step-up checks can call getAuth(req), while exposing the local
  // database identity expected by the existing controllers.
  Object.assign(req.auth, {
    clerkUserId: clerkAuth.userId,
    userId: user.id,
    role: user.role.code,
  });

  next();
}

export function enforceStrictReverification(auth, res, next) {
  if (!auth.has({ reverification: "strict_mfa" })) {
    return res.status(403).json(reverificationError("strict_mfa"));
  }

  next();
}

export function getRoleReverificationPreset(role) {
  return role === "PATIENT" ? "strict" : "strict_mfa";
}

export function enforceRoleReverification(auth, role, res, next) {
  const reverification = getRoleReverificationPreset(role);
  if (!auth.has({ reverification })) {
    return res.status(403).json(reverificationError(reverification));
  }

  next();
}

export function requireReverification(req, res, next) {
  if (isLegacyPasswordAuthEnabled()) {
    next();
    return;
  }

  const clerkAuth = getAuth(req, { acceptsToken: "session_token" });
  if (!clerkAuth.isAuthenticated) {
    throw new AppError("Authentication is required.", 401);
  }

  return enforceRoleReverification(
    clerkAuth,
    req.auth.role,
    res,
    next,
  );
}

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
