import { compare, hash } from "bcryptjs";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { prisma } from "../config/prisma.js";
import { env, isLegacyPasswordAuthEnabled } from "../config/env.js";
import { AppError } from "../common/utils/AppError.js";
import {
  getPasswordResetUrl,
  sendPasswordResetEmail,
} from "./emailService.js";
import {
  normalizeContactNumber,
  patientContactFields,
} from "../common/utils/phone.js";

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

export function getVerifiedPrimaryEmail(clerkUser) {
  const primaryEmailAddress =
    clerkUser.primaryEmailAddress ??
    clerkUser.emailAddresses?.find(
      (emailAddress) => emailAddress.id === clerkUser.primaryEmailAddressId,
    );

  if (!primaryEmailAddress?.emailAddress) {
    throw new AppError("Your Clerk account does not have an email address.", 400);
  }

  if (primaryEmailAddress.verification?.status !== "verified") {
    throw new AppError(
      "Verify your primary email address before accessing e-OPD.",
      403,
    );
  }

  return primaryEmailAddress.emailAddress.trim().toLowerCase();
}

export function getLegalAcceptedAt(clerkUser) {
  if (!clerkUser.legalAcceptedAt) {
    throw new AppError(
      "Accept the e-OPD Terms and Conditions and Privacy Notice before creating an account.",
      403,
    );
  }

  const acceptedAt = new Date(clerkUser.legalAcceptedAt);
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
  /* Carried on the session so the client can route a waiting patient to the
     link screen without a second request. A patient with a claim under review
     has no patient record yet, so profileComplete alone would send them back to
     the profile form they cannot submit. */
  recordClaimsSubmitted: { where: { status: "PENDING" }, select: { id: true } },
};

/* A patient without a record either has not filled the form in yet, or has
   filled it in and is waiting for the counter to confirm which record is
   theirs. Those are different screens. */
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

export async function syncClerkUser(clerkUser, options = {}) {
  const email = getVerifiedPrimaryEmail(clerkUser);
  const clerkIdentityId = getClerkIdentityId(clerkUser.id);

  options.onStage?.("account-lookup");
  const [identityUser, matchingEmailUsers] = await Promise.all([
    prisma.user.findUnique({
      where: { firebaseUid: clerkIdentityId },
      include: userWithProfile,
    }),
    prisma.user.findMany({
      where: { email: { equals: email, mode: "insensitive" } },
      include: userWithProfile,
      take: 2,
    }),
  ]);

  if (matchingEmailUsers.length > 1) {
    throw new AppError(
      "Multiple local accounts use this email address. Contact an administrator before signing in.",
      409,
    );
  }

  const emailUser = matchingEmailUsers[0] ?? null;
  if (identityUser && emailUser && identityUser.id !== emailUser.id) {
    throw new AppError(
      "This Clerk account and email address are linked to different e-OPD accounts.",
      409,
    );
  }

  if (
    emailUser?.firebaseUid &&
    emailUser.firebaseUid !== clerkIdentityId
  ) {
    throw new AppError(
      "This email address is already linked to another Clerk account.",
      409,
    );
  }

  /* A counter-created shell holds somebody's visit history and no identity, so
     binding a Clerk account to it here would hand that history over on the
     strength of an email address alone. It cannot fire today, because a shell's
     email is a synthetic placeholder nobody can register -- but the sign-up
     flow falls back to sign-in on "already has an account", and sign-in links
     whatever it finds. Anyone who later records a real email at the counter
     would turn that fallback into silent account takeover, with no audit entry
     and no review. Claiming a record goes through the counter, not through
     here. */
  if (
    emailUser &&
    !identityUser &&
    emailUser.accountOrigin === "STAFF_REGISTERED" &&
    !emailUser.firebaseUid
  ) {
    throw new AppError(
      "This email address belongs to a hospital record created at the OPD counter. Visit the OPD counter with a valid ID to link it to an online account.",
      409,
    );
  }

  // The production record import leaves historical online accounts without a
  // Clerk identity or verified-email proof. A new Clerk signup with the same
  // email must not inherit that patient's history or a personnel role. Fresh
  // administrator invitations carry server-controlled role metadata; those
  // remain eligible for their normal first sign-in.
  if (
    emailUser &&
    !identityUser &&
    !emailUser.firebaseUid &&
    !emailUser.passwordHash &&
    !emailUser.emailVerifiedAt &&
    (emailUser.role.code === "PATIENT" ||
      clerkUser.publicMetadata?.eopdRole !== emailUser.role.code)
  ) {
    throw new AppError(
      "This historical account needs a verified account transfer before it can sign in. Contact the hospital administrator.",
      403,
    );
  }

  let user = identityUser ?? emailUser;
  const isAlreadyLinked = Boolean(identityUser);
  let createdDuringSync = false;

  if (!isAlreadyLinked && emailUser && options.mode === "sign-up") {
    throw new AppError(
      "This email already has an account. Please sign in instead.",
      409,
    );
  }

  if (!user && options.mode !== "sign-up") {
    throw new AppError(
      "No e-OPD account is linked to this sign-in. Create a patient account first or contact the hospital administrator.",
      403,
    );
  }

  if (!user) {
    options.onStage?.("account-create");
    const legalAcceptedAt = getLegalAcceptedAt(clerkUser);
    const patientRole = await prisma.role.findUnique({
      where: { code: "PATIENT" },
    });

    if (!patientRole?.isActive) {
      throw new AppError("Patient registration is currently unavailable.", 403);
    }

    let createdUser;
    try {
      createdUser = await prisma.user.create({
        data: {
          email,
          firebaseUid: clerkIdentityId,
          roleId: patientRole.id,
          emailVerifiedAt: new Date(),
          termsAcceptedAt: legalAcceptedAt,
          termsVersion: "1.0",
          lastLoginAt: new Date(),
        },
      });
    } catch (error) {
      if (error.code === "P2002") {
        throw new AppError(
          "This email or Clerk account was linked while the request was being processed. Please sign in again.",
          409,
        );
      }
      throw error;
    }

    user = await prisma.user.findUniqueOrThrow({
      where: { id: createdUser.id },
      include: userWithProfile,
    });
    createdDuringSync = true;
  }

  if (user.status !== "ACTIVE") {
    throw new AppError(inactiveAccountMessage, 403);
  }

  if (!user.role.isActive) {
    throw new AppError("This account role is not active.", 403);
  }

  options.onStage?.("account-transaction");
  try {
    user = await prisma.$transaction(async (transaction) => {
      await transaction.passwordResetToken.deleteMany({
        where: { userId: user.id },
      });
      await transaction.userSession.deleteMany({
        where: { userId: user.id },
      });

      return transaction.user.update({
        where: { id: user.id },
        data: {
          email,
          firebaseUid: clerkIdentityId,
          passwordHash: null,
          emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
          lastLoginAt: new Date(),
        },
        include: userWithProfile,
      });
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "This email address or Clerk account is already linked to another e-OPD account.",
        409,
      );
    }
    throw error;
  }

  options.onStage?.("account-serialize");
  const serializedUser = serializeUser(user);

  return {
    ...(isLegacyPasswordAuthEnabled()
      ? { accessToken: createAccessToken(user) }
      : {}),
    user: serializedUser,
    redirectPath: getPatientSetupPath(serializedUser),
    createdDuringSync,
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
    redirectPath: getPatientSetupPath(serializedUser),
  };
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.JWT_SECRET);
}
