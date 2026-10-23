import { protectClinicService } from "../clinic-outage/writerContext.js";
import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import {
  acceptedTotpStep,
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  readMfaKey,
  totpEnrollmentUri,
} from "../security/applicationMfaCrypto.js";
import { consumeRecoveryCode } from "../security/applicationMfaRecovery.js";

const SESSION_ASSURANCE_MS = 12 * 60 * 60 * 1000;
const SENSITIVE_ACTION_STEP_UP_MS = 10 * 60 * 1000;

function requireSessionId(clerkSessionId) {
  if (typeof clerkSessionId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clerkSessionId)) {
    throw new AppError("An active session is required.", 401);
  }
}

function invalidCode() {
  return new AppError("The authenticator code is invalid or expired.", 400);
}

function auditData(userId, action, context) {
  if (!context || context.actorUserId !== userId) {
    throw new AppError("Authenticator audit context is invalid.", 503);
  }
  return {
    actorUserId: userId,
    action,
    entityType: "USER_MFA",
    entityId: userId,
    ipAddress: context.ipAddress ?? null,
    userAgent: context.userAgent ?? null,
  };
}

async function grantAssurance(tx, { userId, clerkSessionId, version, now }) {
  requireSessionId(clerkSessionId);
  const data = {
    factorVersion: version,
    verifiedAt: now,
    stepUpAt: now,
    expiresAt: new Date(now.getTime() + SESSION_ASSURANCE_MS),
  };
  const existing = await tx.userMfaSession.findUnique({
    where: { userId_clerkSessionId: { userId, clerkSessionId } },
    select: { revokedAt: true },
  });
  if (existing?.revokedAt) {
    throw new AppError("This session was revoked. Sign in again.", 401);
  }
  if (existing) {
    const result = await tx.userMfaSession.updateMany({
      where: { userId, clerkSessionId, revokedAt: null },
      data,
    });
    if (result.count !== 1) {
      throw new AppError("This session was revoked. Sign in again.", 401);
    }
    return;
  }
  try {
    await tx.userMfaSession.create({
      data: { userId, clerkSessionId, ...data },
    });
  } catch (error) {
    if (error?.code === "P2002") {
      throw new AppError("Authenticator session changed. Try again.", 409);
    }
    throw error;
  }
}

export async function getApplicationMfaStatus({ userId, clerkSessionId }, database = prisma) {
  requireSessionId(clerkSessionId);
  const [factor, session] = await Promise.all([
    database.userMfaFactor.findUnique({
      where: { userId },
      select: { confirmedAt: true, version: true },
    }),
    database.userMfaSession.findUnique({
      where: { userId_clerkSessionId: { userId, clerkSessionId } },
      select: { factorVersion: true, expiresAt: true, revokedAt: true },
    }),
  ]);
  const enrolled = Boolean(factor?.confirmedAt);
  return {
    enrolled,
    sessionVerified: enrolled && Boolean(session) &&
      session.factorVersion === factor.version &&
      session.revokedAt === null && session.expiresAt > new Date(),
  };
}

async function revokeCurrentApplicationMfaSessionClinicImplementation({
  userId, clerkSessionId, auditContext, now = new Date(),
}, database = prisma) {
  requireSessionId(clerkSessionId);
  const audit = auditData(userId, "MFA_SESSION_REVOKED", auditContext);
  return database.$transaction(async (tx) => {
    const result = await tx.userMfaSession.updateMany({
      where: { userId, clerkSessionId, revokedAt: null },
      data: { revokedAt: now },
    });
    if (result.count > 0) {
      await tx.auditTrail.create({ data: audit });
    }
    return { revoked: result.count > 0 };
  });
}

export async function getApplicationMfaStepUpStatus({
  userId, clerkSessionId, now = new Date(),
}, database = prisma) {
  requireSessionId(clerkSessionId);
  const [factor, session] = await Promise.all([
    database.userMfaFactor.findUnique({
      where: { userId },
      select: { confirmedAt: true, version: true },
    }),
    database.userMfaSession.findUnique({
      where: { userId_clerkSessionId: { userId, clerkSessionId } },
      select: { factorVersion: true, expiresAt: true, revokedAt: true, stepUpAt: true },
    }),
  ]);
  const enrolled = Boolean(factor?.confirmedAt);
  return {
    enrolled,
    recentlySteppedUp: enrolled && Boolean(session) &&
      session.factorVersion === factor.version && session.revokedAt === null &&
      session.expiresAt > now && session.stepUpAt instanceof Date &&
      session.stepUpAt <= now &&
      session.stepUpAt.getTime() > now.getTime() - SENSITIVE_ACTION_STEP_UP_MS,
  };
}

async function beginApplicationMfaEnrollmentClinicImplementation({ userId, email, auditContext }, database = prisma) {
  const audit = auditData(userId, "MFA_ENROLL_SUCCEEDED", auditContext);
  const key = readMfaKey();
  const secret = generateTotpSecret();
  const secretEnvelope = encryptTotpSecret(secret, userId, key);
  await database.$transaction(async (tx) => {
    const existing = await tx.userMfaFactor.findUnique({
      where: { userId }, select: { confirmedAt: true },
    });
    if (existing?.confirmedAt) {
      throw new AppError("Authenticator is already enrolled.", 409);
    }
    if (existing) {
      const result = await tx.userMfaFactor.updateMany({
        where: { userId, confirmedAt: null },
        data: { secretEnvelope, lastAcceptedStep: null, version: { increment: 1 } },
      });
      if (result.count !== 1) {
        throw new AppError("Authenticator enrollment changed. Try again.", 409);
      }
    } else {
      try {
        await tx.userMfaFactor.create({ data: { userId, secretEnvelope } });
      } catch (error) {
        if (error?.code === "P2002") {
          throw new AppError("Authenticator enrollment changed. Try again.", 409);
        }
        throw error;
      }
    }
    await tx.auditTrail.create({ data: audit });
  });
  return { secret, uri: totpEnrollmentUri(secret, email) };
}

async function confirmApplicationMfaEnrollmentClinicImplementation({
  userId, clerkSessionId, code, auditContext, now = new Date(),
}, database = prisma) {
  const audit = auditData(userId, "MFA_ENROLL_CONFIRMED", auditContext);
  requireSessionId(clerkSessionId);
  const key = readMfaKey();
  const factor = await database.userMfaFactor.findUnique({ where: { userId } });
  if (!factor || factor.confirmedAt) {
    throw new AppError("No pending authenticator enrollment exists.", 409);
  }
  const secret = decryptTotpSecret(factor.secretEnvelope, userId, key);
  const step = acceptedTotpStep(secret, code, {
    nowMs: now.getTime(), lastAcceptedStep: factor.lastAcceptedStep,
  });
  if (step === null) throw invalidCode();
  const recoveryCodes = generateRecoveryCodes();
  const recoveryRows = recoveryCodes.map((recoveryCode) => ({
    userId, codeHash: hashRecoveryCode(recoveryCode, userId, key),
  }));
  await database.$transaction(async (tx) => {
    const updated = await tx.userMfaFactor.updateMany({
      where: {
        userId, version: factor.version, confirmedAt: null,
        OR: [
          { lastAcceptedStep: null },
          { lastAcceptedStep: { lt: BigInt(step) } },
        ],
      },
      data: { confirmedAt: now, lastAcceptedStep: BigInt(step) },
    });
    if (updated.count !== 1) throw invalidCode();
    await tx.userMfaRecoveryCode.createMany({ data: recoveryRows });
    await grantAssurance(tx, {
      userId, clerkSessionId, version: factor.version, now,
    });
    await tx.auditTrail.create({ data: audit });
  });
  return { recoveryCodes };
}

async function verifyTotpCode({
  userId, clerkSessionId, code, auditContext, now = new Date(), stepUp = false,
}, database) {
  const audit = auditData(userId,
    stepUp ? "MFA_STEP_UP_VERIFIED" : "MFA_CODE_VERIFIED", auditContext);
  requireSessionId(clerkSessionId);
  const key = readMfaKey();
  const factor = await database.userMfaFactor.findUnique({ where: { userId } });
  if (!factor?.confirmedAt) throw invalidCode();
  const secret = decryptTotpSecret(factor.secretEnvelope, userId, key);
  const step = acceptedTotpStep(secret, code, {
    nowMs: now.getTime(), lastAcceptedStep: factor.lastAcceptedStep,
  });
  if (step === null) throw invalidCode();
  await database.$transaction(async (tx) => {
    const updated = await tx.userMfaFactor.updateMany({
      where: {
        userId, version: factor.version, confirmedAt: { not: null },
        OR: [
          { lastAcceptedStep: null },
          { lastAcceptedStep: { lt: BigInt(step) } },
        ],
      },
      data: { lastAcceptedStep: BigInt(step) },
    });
    if (updated.count !== 1) throw invalidCode();
    await grantAssurance(tx, {
      userId, clerkSessionId, version: factor.version, now,
    });
    await tx.auditTrail.create({ data: audit });
  });
}

export async function verifyApplicationMfaCode(input, database = prisma) {
  return verifyTotpCode({ ...input, stepUp: false }, database);
}

export async function verifyApplicationMfaStepUp(input, database = prisma) {
  return verifyTotpCode({ ...input, stepUp: true }, database);
}

export async function verifyApplicationMfaRecoveryCode({
  userId, clerkSessionId, code, auditContext, now = new Date(),
}, database = prisma) {
  const audit = auditData(userId, "MFA_RECOVERY_CODE_USED", auditContext);
  requireSessionId(clerkSessionId);
  const key = readMfaKey();
  await database.$transaction(async (tx) => {
    const factor = await tx.userMfaFactor.findUnique({
      where: { userId },
      select: { confirmedAt: true, version: true },
    });
    if (!factor?.confirmedAt) throw invalidCode();
    const consumed = await consumeRecoveryCode(tx.userMfaRecoveryCode, {
      userId, code, key, now,
    });
    if (!consumed) throw invalidCode();
    await grantAssurance(tx, {
      userId, clerkSessionId, version: factor.version, now,
    });
    await tx.auditTrail.create({ data: audit });
  });
}

async function resetApplicationMfaFactorClinicImplementation({
  userId, actor, reason, verifierUserId, revokedSessionCount, now = new Date(),
}, database = prisma) {
  if (!actor?.actorUserId || actor.actorUserId === userId ||
      !verifierUserId || verifierUserId === userId ||
      verifierUserId === actor.actorUserId ||
      typeof reason !== "string" || !reason.trim() ||
      !Number.isSafeInteger(revokedSessionCount) || revokedSessionCount < 0) {
    throw new AppError("Authenticator recovery context is invalid.", 409);
  }
  await database.$transaction(async (tx) => {
    const verifier = await tx.user.findUnique({
      where: { id: verifierUserId },
      select: { status: true, deletedAt: true,
        role: { select: { code: true, isActive: true } } },
    });
    if (!verifier || verifier.status !== "ACTIVE" || verifier.deletedAt ||
        !verifier.role?.isActive || verifier.role.code === "PATIENT") {
      throw new AppError("The staff verifier is no longer active.", 409);
    }
    await tx.userMfaSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.userMfaRecoveryCode.deleteMany({ where: { userId } });
    await tx.userMfaFactor.deleteMany({ where: { userId } });
    await tx.auditTrail.create({
      data: {
        ...actor,
        action: "USER_MFA_RECOVERY_COMPLETED",
        entityType: "USER",
        entityId: userId,
        newValues: {
          identityVerificationReason: reason.trim(),
          verifierUserId,
          verifierRole: verifier.role.code,
          revokedSessionCount,
          failedSessionCount: 0,
        },
      },
    });
  });
}

export const revokeCurrentApplicationMfaSession = protectClinicService(revokeCurrentApplicationMfaSessionClinicImplementation, "mfa:0");

export const beginApplicationMfaEnrollment = protectClinicService(beginApplicationMfaEnrollmentClinicImplementation, "mfa:0");

export const confirmApplicationMfaEnrollment = protectClinicService(confirmApplicationMfaEnrollmentClinicImplementation, "mfa:0");

export const resetApplicationMfaFactor = protectClinicService(resetApplicationMfaFactorClinicImplementation, "mfa:0");
