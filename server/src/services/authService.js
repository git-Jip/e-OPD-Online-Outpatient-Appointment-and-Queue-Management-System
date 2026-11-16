import { compare, hash } from "bcryptjs";
import { formatDoctorName } from "../../../shared/doctorName.js";
import { doctorPictureMetadata } from "./doctorPicturePresentation.js";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { prisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { AppError } from "../common/utils/AppError.js";
import {
  getPasswordResetUrl,
  sendPasswordResetEmail,
} from "./emailService.js";
import {
  normalizeContactNumber,
  patientContactFields,
} from "../common/utils/phone.js";
import { supabaseIdentityId } from "../security/supabaseIdentity.js";
import { getPatientForUser } from "./patientService.js";
import { updatePatientProfileSchema } from "../common/validators/patientSchemas.js";
import { lockUserForUpdate, runSerializableTransaction } from "../common/utils/transaction.js";
import { assertHospitalRecoveryRole } from "./hospitalRecoveryState.js";

const roleDashboardPaths = {
  PATIENT: "/patient/dashboard",
  DOCTOR: "/doctor/dashboard",
  DOCTOR_SECRETARY: "/secretary/dashboard",
  OPD_STAFF: "/staff/dashboard",
  ADMIN: "/admin/dashboard",
};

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

export function getVerifiedPrimaryEmail(identityUser) {
  if (!identityUser.email) {
    throw new AppError("Your account does not have an email address.", 400);
  }
  if (!identityUser.email_confirmed_at) {
    throw new AppError("Verify your email address before accessing e-OPD.", 403);
  }
  return identityUser.email.trim().toLowerCase();
}

export function getLegalAcceptedAt(identityUser) {
  if (!identityUser.legalAcceptedAt) {
    throw new AppError(
      "Accept the e-OPD Terms and Conditions and Privacy Notice before creating an account.",
      403,
    );
  }

  const acceptedAt = new Date(identityUser.legalAcceptedAt);
  if (Number.isNaN(acceptedAt.getTime())) {
    throw new AppError(
      "Your legal-consent record could not be verified. Please restart registration.",
      403,
    );
  }

  return acceptedAt;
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

  if (user.role.code === "DOCTOR") return formatDoctorName(profile);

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
    personnelPasswordSetupRequired: user.personnelPasswordSetupRequired,
    displayName: getDisplayName(user),
    ...(user.role.code === "DOCTOR" ? { profilePicture: doctorPictureMetadata(user.doctor) } : {}),
    firstName: profile?.firstName ?? "",
    lastName: profile?.lastName ?? "",
    profileComplete: Boolean(profile),
    pendingRecordClaim: (user.recordClaimsSubmitted?.length ?? 0) > 0,
  };
}

const userWithProfile = {
  role: true,
  patient: true,
  doctor: true,
  doctorSecretary: true,
  opdStaff: true,
  administrator: true,
  // A pending previous-record connection is independent of current profile access.
  recordClaimsSubmitted: { where: { status: "PENDING" }, select: { id: true } },
};

/* A complete current profile always opens the dashboard, including while a
   previous record connection awaits verification. */
function getPatientSetupPath(serializedUser) {
  if (serializedUser.role !== "PATIENT" || serializedUser.profileComplete) {
    return roleDashboardPaths[serializedUser.role];
  }

  return serializedUser.pendingRecordClaim
    ? "/patient/link-record"
    : "/patient/profile";
}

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

  const normalizedContactNumber = normalizeContactNumber(input.contactNumber);
  const existingContactUser = normalizedContactNumber
    ? await prisma.user.findFirst({
        where: {
          patient: { is: { contactNumberNormalized: normalizedContactNumber } },
        },
      })
    : null;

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
            ...patientContactFields(input.contactNumber),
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

  const serializedUser = serializeUser(user);

  return {
    accessToken: createAccessToken(user),
    user: serializedUser,
    redirectPath: getPatientSetupPath(serializedUser),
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

  if (user.role.code === "PATIENT" && !user.patient && updatePatientProfileSchema.safeParse(user.pendingPatientProfile).success) {
    user.patient = await getPatientForUser(userId);
  }

  const serializedUser = serializeUser(user);

  return {
    user: serializedUser,
    redirectPath: getPatientSetupPath(serializedUser),
  };
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.JWT_SECRET);
}

export async function syncSupabaseUser(identity, options = {}) {
  const authUser = identity.user;
  const email = getVerifiedPrimaryEmail(authUser);
  const authIdentityId = supabaseIdentityId(authUser.id);
  let signupProfile;
  if (options.signupProfile || options.signupEmail) {
    if (options.mode !== "sign-up" ||
        options.signupEmail?.trim().toLowerCase() !== email || !options.signupProfile) {
      throw new AppError("These signup details belong to a different account. Return to registration.", 400);
    }
    // Only validated patient fields are retained; identifiers, email and
    // passwords supplied in a profile cannot enter this recovery snapshot.
    signupProfile = JSON.parse(JSON.stringify(updatePatientProfileSchema.parse(options.signupProfile)));
  }
  const [linkedUser, emailUsers] = await Promise.all([
    prisma.user.findUnique({ where: { firebaseUid: authIdentityId }, include: userWithProfile }),
    prisma.user.findMany({
      where: { email: { equals: email, mode: "insensitive" } },
      include: userWithProfile,
      take: 2,
    }),
  ]);
  if (emailUsers.length > 1) {
    throw new AppError("Multiple local accounts use this email. Contact an administrator.", 409);
  }
  const emailUser = emailUsers[0] ?? null;
  await assertHospitalRecoveryRole(linkedUser?.role.code);
  if (linkedUser && emailUser && linkedUser.id !== emailUser.id) {
    throw new AppError("This sign-in and email belong to different e-OPD accounts.", 409);
  }
  if (emailUser?.firebaseUid && emailUser.firebaseUid !== authIdentityId) {
    throw new AppError("This email is already linked to another account.", 409);
  }
  if (emailUser && !linkedUser) {
    // An email match alone must never claim a staff or counter patient record.
    throw new AppError("This email needs an administrator or OPD staff account connection.", 409);
  }

  let user = linkedUser;
  let createdDuringSync = false;
  if (!user && options.mode !== "sign-up") {
    throw new AppError("Create a patient account first or contact the hospital administrator.", 403);
  }
  if (!user) {
    if (options.termsAccepted !== true) {
      throw new AppError("Accept the Terms and Conditions and Privacy Notice before creating an account.", 403);
    }
    const patientRole = await prisma.role.findUnique({ where: { code: "PATIENT" } });
    if (!patientRole?.isActive) {
      throw new AppError("Patient registration is currently unavailable.", 403);
    }
    try {
      user = await prisma.user.create({
        data: {
          email,
          firebaseUid: authIdentityId,
          roleId: patientRole.id,
          emailVerifiedAt: new Date(),
          termsAcceptedAt: new Date(),
          termsVersion: "1.0",
          lastLoginAt: new Date(),
          ...(signupProfile ? { pendingPatientProfile: signupProfile } : {}),
        },
        include: userWithProfile,
      });
      createdDuringSync = true;
    } catch (error) {
      if (error.code === "P2002") {
        throw new AppError("This account was linked while registration was being processed. Sign in again.", 409);
      }
      throw error;
    }
  }
  if (user.status !== "ACTIVE" || !user.role.isActive) {
    throw new AppError(inactiveAccountMessage, 403);
  }
  if (signupProfile && user.role.code === "PATIENT" && !user.patient && !createdDuringSync) {
    user = await runSerializableTransaction(prisma, async (transaction) => {
      // Staff connections and profile creation use this same lock. Re-read
      // after locking so a stale signup cannot overwrite a completed profile.
      await lockUserForUpdate(transaction, user.id);
      const current = await transaction.user.findUniqueOrThrow({
        where: { id: user.id }, include: userWithProfile,
      });
      if (current.firebaseUid !== authIdentityId) throw new AppError("Your sign-in changed. Try again.", 409);
      if (current.status !== "ACTIVE" || !current.role.isActive) throw new AppError(inactiveAccountMessage, 403);
      if (current.role.code !== "PATIENT" || current.patient) return current;
      return transaction.user.update({
        where: { id: current.id }, data: { pendingPatientProfile: signupProfile }, include: userWithProfile,
      });
    });
  }
  if (user.role.code === "PATIENT" && !user.patient && updatePatientProfileSchema.safeParse(user.pendingPatientProfile).success) {
    user.patient = await getPatientForUser(user.id);
  }
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  const serializedUser = serializeUser(user);
  return {
    user: serializedUser,
    redirectPath: getPatientSetupPath(serializedUser),
    createdDuringSync,
  };
}
