import { AppError } from "../common/utils/AppError.js";
import { prisma } from "../config/prisma.js";
import {
  getSessionVersion,
  verifyAccessToken,
} from "../services/authService.js";

export async function authenticate(req, _res, next) {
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

  next();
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
