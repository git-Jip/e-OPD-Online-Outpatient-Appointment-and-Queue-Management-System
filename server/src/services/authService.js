import { compare, hash } from "bcryptjs";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { prisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { AppError } from "../common/utils/AppError.js";
import {
  getPasswordResetUrl,
  sendPasswordResetEmail,
} from "./emailService.js";

const roleDashboardPaths = {
  PATIENT: "/patient/dashboard",
  DOCTOR: "/doctor/dashboard",
  DOCTOR_SECRETARY: "/secretary/dashboard",
  OPD_STAFF: "/staff/dashboard",
  ADMIN: "/admin/dashboard",
};

const clerkIdentityPrefix = "clerk:";

/**
 * Creates a non-reversible version marker for password-backed sessions.
 * @param passwordHash - Stored password hash.
 * @returns Session version marker.
 */
export function getSessionVersion(passwordHash) {
  return crypto
    .createHash("sha256")
    .update(passwordHash ?? "")
    .digest("base64url");
}

function createAccessToken(user) {
  return jwt.sign(
    {
      role: user.role.code,
      sessionVersion: getSessionVersion(user.passwordHash),
    },
    env.JWT_SECRET,
    {
      subject: user.id,
      expiresIn: env.JWT_EXPIRES_IN,
    },
  );
}

function getClerkIdentityId(clerkUserId) {
  return `${clerkIdentityPrefix}${clerkUserId}`;
}

function getDisplayName(user) {
  const profile =
    (user.role.code === "DOCTOR"
      ? user.doctor
      : user.role.code === "DOCTOR_SECRETARY"
        ? user.doctorSecretary
        : user.role.code === "OPD_STAFF"
          ? user.opdStaff
          : user.role.code === "ADMIN"
            ? user.administrator
            : user.patient) ??
    user.patient ??
    user.doctor ??
    user.doctorSecretary ??
    user.opdStaff ??
    user.administrator;

  if (!profile) {
    return user.email;
  }

  return [profile.firstName, profile.lastName, profile.suffix]
    .filter(Boolean)
    .join(" ");
}

function serializeUser(user) {
  const profile =
    user.patient ??
    user.doctor ??
    user.doctorSecretary ??
    user.opdStaff ??
    user.administrator;

  return {
    id: user.id,
    email: user.email,
    role: user.role.code,
    status: user.status,
    displayName: getDisplayName(user),
    profileComplete: Boolean(profile),
  };
}

const userWithProfile = {
  role: true,
  patient: true,
  doctor: true,
  doctorSecretary: true,
  opdStaff: true,
  administrator: true,
};

const inactiveAccountMessage =
  "Your account is not active yet. Please contact the hospital administrator or OPD staff.";

export async function signUpPatient(input) {
  const existingEmailUser = await prisma.user.findUnique({
    where: { email: input.email },
  });

  if (existingEmailUser) {
    throw new AppError(
      "This email already has an account. Please sign in instead.",
      409,
    );
  }

  const existingContactUser = await prisma.user.findFirst({
    where: {
      patient: { is: { contactNumber: input.contactNumber } },
    },
  });

  if (existingContactUser) {
    throw new AppError(
      "This contact number is already connected to an account. Please sign in instead or contact OPD staff.",
      409,
    );
  }

  const duplicatePatient = await prisma.patient.findFirst({
    where: {
      firstName: { equals: input.firstName, mode: "insensitive" },
      lastName: { equals: input.lastName, mode: "insensitive" },
      dateOfBirth: input.dateOfBirth,
    },
  });

  if (duplicatePatient) {
    throw new AppError(
      "A patient with the same name and date of birth may already be registered.",
      409,
    );
  }

  const patientRole = await prisma.role.findUnique({
    where: { code: "PATIENT" },
  });

  if (!patientRole) {
    throw new AppError("Patient role is not configured.", 500);
  }

  if (!patientRole.isActive) {
    throw new AppError("Patient registration is currently unavailable.", 403);
  }

  const passwordHash = await hash(input.password, 12);

  let user;
  try {
    const createdUser = await prisma.user.create({
      data: {
        email: input.email,
        passwordHash,
        roleId: patientRole.id,
        termsAcceptedAt: new Date(),
        termsVersion: "1.0",
        patient: {
          create: {
            firstName: input.firstName,
            middleName: input.middleName || null,
            lastName: input.lastName,
            suffix: input.suffix || null,
            contactNumber: input.contactNumber,
            gender: input.gender || null,
            addressLine: input.addressLine,
            city: input.city || null,
            province: input.province || null,
            postalCode: input.postalCode || null,
            dateOfBirth: input.dateOfBirth,
            isExistingHospitalPatient: Boolean(input.isExistingHospitalPatient),
            hospitalPatientNumber: input.hospitalPatientNumber || null,
            lastHospitalVisitDate: input.lastHospitalVisitDate || null,
            previousHospitalDoctor: input.previousHospitalDoctor || null,
          },
        },
      },
    });
    user = await prisma.user.findUniqueOrThrow({
      where: { id: createdUser.id },
      include: userWithProfile,
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "This email or contact number is already connected to an account. Please sign in instead.",
        409,
      );
    }
    throw error;
  }

  return {
    accessToken: createAccessToken(user),
    user: serializeUser(user),
    redirectPath: roleDashboardPaths[user.role.code],
  };
}

export async function login(input) {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
    include: userWithProfile,
  });

  if (!user?.passwordHash) {
    throw new AppError("Invalid email or password.", 401);
  }

  const passwordMatches = await compare(input.password, user.passwordHash);

  if (!passwordMatches) {
    throw new AppError("Invalid email or password.", 401);
  }

  if (user.status !== "ACTIVE") {
    throw new AppError(inactiveAccountMessage, 403);
  }

  if (!user.role.isActive) {
    throw new AppError("This account role is not active.", 403);
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  return {
    accessToken: createAccessToken(user),
    user: serializeUser(user),
    redirectPath: roleDashboardPaths[user.role.code],
  };
}

export async function syncClerkUser(clerkUser, options = {}) {
  const primaryEmail =
    clerkUser.primaryEmailAddress?.emailAddress ??
    clerkUser.emailAddresses?.find((emailAddress) => emailAddress.emailAddress)
      ?.emailAddress;

  if (!primaryEmail) {
    throw new AppError("Your Clerk account does not have an email address.", 400);
  }

  const email = primaryEmail.trim().toLowerCase();
  const clerkIdentityId = getClerkIdentityId(clerkUser.id);

  let user = await prisma.user.findFirst({
    where: {
      OR: [{ firebaseUid: clerkIdentityId }, { email }],
    },
    include: userWithProfile,
  });

  if (user && options.mode === "sign-up") {
    throw new AppError(
      "This email already has an account. Please sign in instead.",
      409,
    );
  }

  if (user?.firebaseUid && user.firebaseUid !== clerkIdentityId) {
    throw new AppError(
      "This email address is already linked to another external sign-in account.",
      409,
    );
  }

  if (!user) {
    const patientRole = await prisma.role.findUnique({
      where: { code: "PATIENT" },
    });

    if (!patientRole?.isActive) {
      throw new AppError("Patient registration is currently unavailable.", 403);
    }

    const createdUser = await prisma.user.create({
      data: {
        email,
        firebaseUid: clerkIdentityId,
        roleId: patientRole.id,
        emailVerifiedAt: new Date(),
        termsAcceptedAt: new Date(),
        termsVersion: "1.0",
        lastLoginAt: new Date(),
      },
    });

    user = await prisma.user.findUniqueOrThrow({
      where: { id: createdUser.id },
      include: userWithProfile,
    });
  }

  if (user.status !== "ACTIVE") {
    throw new AppError(inactiveAccountMessage, 403);
  }

  if (!user.role.isActive) {
    throw new AppError("This account role is not active.", 403);
  }

  user = await prisma.user.update({
    where: { id: user.id },
    data: {
      email,
      firebaseUid: user.firebaseUid ?? clerkIdentityId,
      emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
      lastLoginAt: new Date(),
    },
    include: userWithProfile,
  });

  const serializedUser = serializeUser(user);

  return {
    accessToken: createAccessToken(user),
    user: serializedUser,
    redirectPath:
      user.role.code === "PATIENT" && !serializedUser.profileComplete
        ? "/patient/profile"
        : roleDashboardPaths[user.role.code],
  };
}

export async function requestPasswordReset(email) {
  const user = await prisma.user.findUnique({ where: { email } });

  if (!user) {
    return {};
  }

  const resetToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(resetToken).digest("hex");

  await prisma.$transaction(async (transaction) => {
    await transaction.passwordResetToken.deleteMany({
      where: { userId: user.id, usedAt: null },
    });
    await transaction.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });
  });

  await sendPasswordResetEmail({
    email: user.email,
    resetUrl: getPasswordResetUrl(resetToken),
  });

  return env.NODE_ENV === "production" ? {} : { resetToken };
}

export async function resetPassword(input) {
  const tokenHash = crypto
    .createHash("sha256")
    .update(input.token)
    .digest("hex");

  const resetRecord = await prisma.passwordResetToken.findFirst({
    where: {
      tokenHash,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
  });

  if (!resetRecord) {
    throw new AppError("This reset link is invalid or has expired.", 400);
  }

  const passwordHash = await hash(input.password, 12);

  await prisma.$transaction(async (transaction) => {
    await transaction.user.update({
      where: { id: resetRecord.userId },
      data: { passwordHash },
    });
    await transaction.passwordResetToken.update({
      where: { id: resetRecord.id },
      data: { usedAt: new Date() },
    });
    await transaction.userSession.deleteMany({
      where: { userId: resetRecord.userId },
    });
  });
}

export async function getCurrentUser(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: userWithProfile,
  });

  if (!user || user.status !== "ACTIVE") {
    throw new AppError("User account is unavailable.", 401);
  }

  const serializedUser = serializeUser(user);

  return {
    user: serializedUser,
    redirectPath:
      user.role.code === "PATIENT" && !serializedUser.profileComplete
        ? "/patient/profile"
        : roleDashboardPaths[user.role.code],
  };
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.JWT_SECRET);
}
