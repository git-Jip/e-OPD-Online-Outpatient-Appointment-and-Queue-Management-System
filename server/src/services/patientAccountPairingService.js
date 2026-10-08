import { prisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { AppError } from "../common/utils/AppError.js";
import { lockUserForUpdate, runSerializableTransaction } from "../common/utils/transaction.js";
import {
  generatePairingCode,
  hashPairingCode,
  normalizePairingCode,
  pairingSecretKey,
  pairingStatus,
} from "../security/patientAccountPairingCode.js";
import { writeAuditTrail } from "./auditService.js";
import { CLAIMABLE_SHELL_USER } from "./patientMatchService.js";
import { resolveRegistrationScope } from "./patientRegistrationScope.js";

const FIVE_MINUTES_MS = 5 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 3;

function safeAuditContext(context) {
  return {
    actorUserId: context.actorUserId,
    ipAddress: context.ipAddress,
    userAgent: context.userAgent,
  };
}

function targetWhere(id) {
  return { id, user: CLAIMABLE_SHELL_USER };
}

function activeBoundWhere(claimantUserId, now) {
  return {
    claimantUserId,
    boundAt: { not: null },
    expiresAt: { gt: now },
    consumedAt: null,
    cancelledAt: null,
  };
}

export async function issueAccountPairing(context, input, options = {}) {
  const {
    database = prisma,
    currentTime = () => new Date(),
    newCode = generatePairingCode,
    audit = writeAuditTrail,
    secretHex = env.PATIENT_ACCOUNT_PAIRING_SECRET,
  } = options;
  const key = pairingSecretKey(secretHex);
  if (Boolean(input.registrationProof) === Boolean(input.physicalIdChecked) ||
      (input.registrationProof && input.legacyClaimId)) {
    throw new AppError("Use the registration handoff or confirm the physical ID.", 400);
  }

  for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
    const code = newCode();
    const normalized = normalizePairingCode(code);
    if (!normalized) throw new Error("Pairing code generator produced an invalid code.");
    const codeHash = hashPairingCode(normalized, key);

    try {
      const pairing = await runSerializableTransaction(database, async (transaction) => {
        const initiator = await transaction.user.findUnique({
          where: { id: context.actorUserId },
          include: { role: true },
        });
        if (!initiator || initiator.role.code !== "OPD_STAFF" ||
            initiator.status !== "ACTIVE" || initiator.deletedAt) {
          throw new AppError("Only active OPD staff can issue a pairing code.", 403);
        }

        await transaction.$queryRaw`
          SELECT "id" FROM "PatientProfile"
          WHERE "id" = ${input.targetPatientId}::uuid FOR UPDATE
        `;
        const now = currentTime();
        const target = await transaction.patient.findFirst({
          where: targetWhere(input.targetPatientId),
          select: { id: true },
        });
        if (!target) throw new AppError("This counter record is not available for account connection.", 409);
        const archived = await transaction.archive.findFirst({
          where: { entityType: "PATIENT", entityId: target.id, restoredAt: null },
          select: { id: true },
        });
        if (archived) throw new AppError("This counter record is not available for account connection.", 409);
        const registrationScope = input.registrationProof
          ? await resolveRegistrationScope(transaction, context, input, secretHex, now)
          : null;

        let legacyClaim = null;
        if (input.legacyClaimId) {
          legacyClaim = await transaction.patientRecordClaim.findUnique({
            where: { id: input.legacyClaimId },
          });
          if (!legacyClaim || legacyClaim.targetPatientId !== target.id || legacyClaim.status !== "PENDING") {
            throw new AppError("That pending request is no longer available for this record.", 409);
          }
        }

        const staleIds = (await transaction.patientAccountPairing.findMany({
          where: { boundAt: null, consumedAt: null, expiresAt: { lt: new Date(now.getTime() - ONE_DAY_MS) } },
          orderBy: { expiresAt: "asc" },
          take: 100,
          select: { id: true },
        })).map(({ id }) => id);
        if (staleIds.length) {
          await transaction.patientAccountPairing.deleteMany({ where: { id: { in: staleIds } } });
        }

        const earlier = await transaction.patientAccountPairing.findMany({
          where: {
            initiatedByUserId: context.actorUserId,
            targetPatientId: target.id,
            consumedAt: null,
            cancelledAt: null,
          },
          select: { id: true },
        });
        if (earlier.length) {
          await transaction.patientAccountPairing.updateMany({
            where: { id: { in: earlier.map(({ id }) => id) }, consumedAt: null, cancelledAt: null },
            data: { cancelledAt: now },
          });
          for (const prior of earlier) {
            await audit({
              database: transaction,
              ...safeAuditContext(context),
              action: "PATIENT_ACCOUNT_PAIRING_REISSUE_CANCELLED",
              entityType: "PATIENT_ACCOUNT_PAIRING",
              entityId: prior.id,
              newValues: { targetPatientId: target.id },
            });
          }
        }

        const issuedAt = currentTime();
        if (registrationScope && issuedAt >= registrationScope.automaticUntil) {
          throw new AppError("This registration handoff is unavailable. Ask OPD staff for help.", 409);
        }
        const created = await transaction.patientAccountPairing.create({
          data: {
            codeHash,
            targetPatientId: target.id,
            initiatedByUserId: context.actorUserId,
            legacyClaimId: legacyClaim?.id ?? null,
            legacyClaimUpdatedAt: legacyClaim?.updatedAt ?? null,
            ...registrationScope,
            createdAt: issuedAt,
            expiresAt: new Date(Math.min(
              issuedAt.getTime() + FIVE_MINUTES_MS,
              registrationScope?.automaticUntil.getTime() ?? Infinity,
            )),
          },
        });
        await audit({
          database: transaction,
          ...safeAuditContext(context),
          action: "PATIENT_ACCOUNT_PAIRING_ISSUED",
          entityType: "PATIENT_ACCOUNT_PAIRING",
          entityId: created.id,
          newValues: {
            targetPatientId: target.id,
            legacyClaimId: legacyClaim?.id ?? null,
            registrationAppointmentId: registrationScope?.registrationAppointmentId ?? null,
            physicalIdChecked: !registrationScope,
          },
        });
        return created;
      });
      return {
        pairing: { id: pairing.id, targetPatientId: pairing.targetPatientId, status: "ISSUED", expiresAt: pairing.expiresAt },
        code,
      };
    } catch (error) {
      if (error.code !== "P2002" || attempt === MAX_CODE_ATTEMPTS - 1) throw error;
    }
  }
  throw new Error("Pairing code collision retry was exhausted.");
}

export { bindAccountPairing } from "./patientAccountRedemptionService.js";

function publicPairing(pairing, now) {
  return {
    id: pairing.id,
    status: pairingStatus(pairing, now),
    expiresAt: pairing.expiresAt,
  };
}

async function isStaffPreviewStale(database, pairing) {
  const target = await database.patient.findFirst({
    where: targetWhere(pairing.targetPatientId), select: { id: true },
  });
  if (!target) return true;
  if (pairing.legacyClaimId) {
    const claim = pairing.legacyClaim;
    if (!claim || claim.status !== "PENDING" ||
        claim.targetPatientId !== pairing.targetPatientId ||
        claim.updatedAt.getTime() !== pairing.legacyClaimUpdatedAt?.getTime() ||
        (pairing.claimantUserId && claim.claimantUserId !== pairing.claimantUserId)) {
      return true;
    }
  }
  const resolved = await database.patientRecordClaim.findFirst({
    where: {
      status: { in: ["DISMISSED", "REJECTED"] },
      updatedAt: { gte: pairing.createdAt },
      OR: [
        { targetPatientId: pairing.targetPatientId },
        ...(pairing.claimantUserId ? [{ claimantUserId: pairing.claimantUserId }] : []),
      ],
    },
    select: { id: true },
  });
  if (resolved) return true;
  if (!pairing.claimantUserId) return false;
  const pending = await database.patientRecordClaim.findMany({
    where: { claimantUserId: pairing.claimantUserId, status: "PENDING" },
    take: 2, select: { id: true, targetPatientId: true, updatedAt: true },
  });
  return pending.length > 1 ||
    (pending[0] && (pending[0].targetPatientId !== pairing.targetPatientId ||
      pending[0].id !== pairing.legacyClaimId ||
      pending[0].updatedAt.getTime() !== pairing.legacyClaimUpdatedAt?.getTime()));
}

export async function getStaffAccountPairing(context, id, options = {}) {
  const { database = prisma, currentTime = () => new Date() } = options;
  const pairing = await database.patientAccountPairing.findFirst({
    where: { id, initiatedByUserId: context.actorUserId },
    include: {
      target: { select: { id: true, firstName: true, lastName: true, dateOfBirth: true } },
      claimant: { select: { id: true, email: true } },
      legacyClaim: { select: {
        id: true, status: true, targetPatientId: true, claimantUserId: true,
        updatedAt: true, submittedFullName: true, submittedContactNumber: true,
        submittedDateOfBirth: true,
      } },
    },
  });
  if (!pairing) throw new AppError("Pairing context was not found.", 404);
  const now = currentTime();
  const result = publicPairing(pairing, now);
  if (["ISSUED", "BOUND"].includes(result.status) &&
      await isStaffPreviewStale(database, pairing)) result.status = "STALE";
  return {
    pairing: { ...result, targetPatientId: pairing.targetPatientId },
    target: pairing.target,
    receivingAccount: pairing.claimant && {
      userId: pairing.claimant.id, email: pairing.claimant.email,
    },
    legacyEvidence: pairing.legacyClaim && {
      id: pairing.legacyClaim.id,
      status: pairing.legacyClaim.status,
      updatedAt: pairing.legacyClaimUpdatedAt,
      submittedFullName: pairing.legacyClaim.submittedFullName,
      submittedContactNumber: pairing.legacyClaim.submittedContactNumber,
      submittedDateOfBirth: pairing.legacyClaim.submittedDateOfBirth,
    },
  };
}

export async function getPatientAccountPairing(userId, options = {}) {
  const { database = prisma, currentTime = () => new Date() } = options;
  const now = currentTime();
  const active = await database.patientAccountPairing.findMany({
    where: activeBoundWhere(userId, now), take: 2,
    orderBy: { boundAt: "desc" },
  });
  if (active.length > 1) {
    throw new AppError("Multiple counter connections need staff attention.", 409);
  }
  const latest = active[0] ?? await database.patientAccountPairing.findFirst({
    where: { claimantUserId: userId },
    orderBy: [{ boundAt: "desc" }, { createdAt: "desc" }],
  });
  return { pairing: latest ? publicPairing(latest, now) : null };
}

async function cancelPairing(transaction, pairing, context, now, audit) {
  const status = pairingStatus(pairing, now);
  if (status !== "ISSUED" && status !== "BOUND") {
    return { pairing: publicPairing(pairing, now) };
  }
  const changed = await transaction.patientAccountPairing.updateMany({
    where: {
      id: pairing.id, consumedAt: null, cancelledAt: null,
      expiresAt: { gt: now },
    },
    data: { cancelledAt: now },
  });
  if (changed.count !== 1) {
    const latest = await transaction.patientAccountPairing.findUniqueOrThrow({
      where: { id: pairing.id },
    });
    return { pairing: publicPairing(latest, now) };
  }
  await audit({
    database: transaction,
    ...safeAuditContext(context),
    action: "PATIENT_ACCOUNT_PAIRING_CANCELLED",
    entityType: "PATIENT_ACCOUNT_PAIRING",
    entityId: pairing.id,
    newValues: { targetPatientId: pairing.targetPatientId, claimantUserId: pairing.claimantUserId },
  });
  return { pairing: { id: pairing.id, status: "CANCELLED", expiresAt: pairing.expiresAt } };
}

export async function cancelStaffAccountPairing(context, id, options = {}) {
  const { database = prisma, currentTime = () => new Date(), audit = writeAuditTrail } = options;
  return runSerializableTransaction(database, async (transaction) => {
    const owned = await transaction.patientAccountPairing.findFirst({
      where: { id, initiatedByUserId: context.actorUserId }, select: { id: true },
    });
    if (!owned) throw new AppError("Pairing context was not found.", 404);
    await transaction.$queryRaw`
      SELECT "id" FROM "PatientAccountPairing" WHERE "id" = ${id}::uuid FOR UPDATE
    `;
    const pairing = await transaction.patientAccountPairing.findUniqueOrThrow({ where: { id } });
    return cancelPairing(transaction, pairing, context, currentTime(), audit);
  });
}

export async function cancelPatientAccountPairing(context, options = {}) {
  const { database = prisma, currentTime = () => new Date(), audit = writeAuditTrail } = options;
  return runSerializableTransaction(database, async (transaction) => {
    await lockUserForUpdate(transaction, context.actorUserId);
    const now = currentTime();
    const active = await transaction.patientAccountPairing.findMany({
      where: activeBoundWhere(context.actorUserId, now),
      orderBy: { boundAt: "desc" }, take: 2,
    });
    if (active.length > 1) {
      throw new AppError("Multiple counter connections need staff attention.", 409);
    }
    if (!active.length) {
      const latest = await transaction.patientAccountPairing.findFirst({
        where: { claimantUserId: context.actorUserId },
        orderBy: [{ boundAt: "desc" }, { createdAt: "desc" }],
      });
      return { pairing: latest ? publicPairing(latest, now) : null };
    }
    await transaction.$queryRaw`
      SELECT "id" FROM "PatientAccountPairing"
      WHERE "id" = ${active[0].id}::uuid FOR UPDATE
    `;
    const pairing = await transaction.patientAccountPairing.findUniqueOrThrow({
      where: { id: active[0].id },
    });
    return cancelPairing(transaction, pairing, context, currentTime(), audit);
  });
}
