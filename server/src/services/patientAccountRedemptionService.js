import { identityClient } from "../security/supabaseIdentity.js";
import { prisma } from "../config/prisma.js";
import { publishDataChanged } from "../realtime.js";
import { env } from "../config/env.js";
import { AppError } from "../common/utils/AppError.js";
import { lockUserForUpdate, runSerializableTransaction } from "../common/utils/transaction.js";
import { hashPairingCode, normalizePairingCode, pairingSecretKey } from "../security/patientAccountPairingCode.js";
import { automaticHandoffDeadline } from "../security/patientRegistrationHandoff.js";
import { getLegalAcceptedAt, getVerifiedPrimaryEmail } from "./authService.js";
import { writeAuditTrail } from "./auditService.js";
import { CLAIMABLE_SHELL_USER } from "./patientMatchService.js";
import { validPairingSession } from "./patientAccountConnectionService.js";
import { transferCounterPatient } from "./patientAccountTransferService.js";
import { protectClinicService } from "../clinic-outage/writerContext.js";

function unavailableCode() {
  return new AppError("This pairing code is unavailable. Ask OPD staff for a new code.", 404);
}

async function assertAutomaticScope(transaction, pairing, target, now) {
  if (!pairing.automaticUntil || pairing.automaticUntil <= now || pairing.legacyClaimId) {
    throw unavailableCode();
  }
  const appointment = await transaction.appointment.findUnique({
    where: { id: pairing.registrationAppointmentId },
    select: { id: true, patientId: true, bookedById: true, source: true, createdAt: true },
  });
  if (!appointment || appointment.patientId !== target.id ||
      appointment.bookedById !== pairing.initiatedByUserId ||
      appointment.source !== "WALK_IN" ||
      automaticHandoffDeadline(appointment.createdAt).getTime() !== pairing.automaticUntil.getTime() ||
      await transaction.appointment.count({ where: { patientId: target.id } }) !== 1) {
    throw unavailableCode();
  }
  const staff = await transaction.user.findUnique({
    where: { id: pairing.initiatedByUserId }, include: { role: true },
  });
  const permission = staff && await transaction.rolePermission.findFirst({
    where: { roleId: staff.roleId, permission: { code: "PATIENT_RECORD_CLAIM_REVIEW" } },
    select: { roleId: true },
  });
  if (!staff || staff.status !== "ACTIVE" || staff.deletedAt ||
      staff.role.code !== "OPD_STAFF" || !staff.role.isActive || !permission) {
    throw unavailableCode();
  }
  if (await transaction.patientRecordClaim.findFirst({
    where: { targetPatientId: target.id, status: "PENDING" }, select: { id: true },
  })) {
    throw new AppError("A competing record request needs OPD staff resolution.", 409);
  }
}

/** Redeem a code for either a new registration or an ID-checked older record. */
export async function bindAccountPairing(context, input, options = {}) {
  const {
    database = prisma,
    currentTime = () => new Date(),
    fetchClerkUser = (id) => identityClient.users.getUser(id),
    fetchSession = (id) => identityClient.sessions.getSession(id),
    audit = writeAuditTrail,
    secretHex = env.PATIENT_ACCOUNT_PAIRING_SECRET,
  } = options;
  const normalized = normalizePairingCode(input.code);
  if (!normalized) throw unavailableCode();
  if (!context.clerkUserId || !context.clerkSessionId) {
    throw new AppError("Sign in again to connect your account.", 401);
  }
  const codeHash = hashPairingCode(normalized, pairingSecretKey(secretHex));

  let clerkUser;
  try {
    clerkUser = await fetchClerkUser(context.clerkUserId);
  } catch {
    throw new AppError("Account verification is temporarily unavailable.", 503);
  }
  if (clerkUser?.id !== context.clerkUserId) {
    throw new AppError("Account verification failed. Sign in again.", 403);
  }
  const verifiedEmail = getVerifiedPrimaryEmail(clerkUser);
  getLegalAcceptedAt(clerkUser);

  // A new-record code needs live session proof before any ownership write.
  const candidate = await database.patientAccountPairing.findUnique({
    where: { codeHash }, select: { id: true, registrationAppointmentId: true },
  });
  let session = null;
  if (candidate?.registrationAppointmentId) {
    try {
      session = await fetchSession(context.clerkSessionId);
    } catch {
      throw new AppError("Patient session verification is temporarily unavailable.", 503);
    }
    if (!validPairingSession(session, {
      clerkUserId: context.clerkUserId, clerkSessionId: context.clerkSessionId,
    }, currentTime())) throw unavailableCode();
  }

  const bind = protectClinicService(async () => runSerializableTransaction(database, async (transaction) => {
    await lockUserForUpdate(transaction, context.actorUserId);
    const claimant = await transaction.user.findUnique({
      where: { id: context.actorUserId },
      include: { role: true, patient: { select: { id: true } } },
    });
    if (!claimant || claimant.role.code !== "PATIENT" || !claimant.role.isActive ||
        claimant.status !== "ACTIVE" || claimant.deletedAt ||
        claimant.accountOrigin !== "SELF_SIGNUP" || claimant.patient ||
        claimant.firebaseUid !== `supabase:${context.clerkUserId}` ||
        !claimant.emailVerifiedAt || !claimant.termsAcceptedAt ||
        claimant.email.toLowerCase() !== verifiedEmail) {
      throw new AppError("This account is not ready to receive a counter record.", 409);
    }

    const initial = await transaction.patientAccountPairing.findUnique({ where: { codeHash } });
    if (!initial) throw unavailableCode();
    await transaction.$queryRaw`
      SELECT "id" FROM "PatientProfile"
      WHERE "id" = ${initial.targetPatientId}::uuid FOR UPDATE
    `;
    await transaction.$queryRaw`
      SELECT "id" FROM "PatientAccountPairing"
      WHERE "id" = ${initial.id}::uuid FOR UPDATE
    `;
    const pairing = await transaction.patientAccountPairing.findUnique({ where: { id: initial.id } });
    const now = currentTime();
    if (!pairing || pairing.codeHash !== codeHash || pairing.boundAt || pairing.consumedAt ||
        pairing.cancelledAt || pairing.expiresAt <= now) throw unavailableCode();
    if (pairing.registrationAppointmentId &&
        !validPairingSession(session, {
          clerkUserId: context.clerkUserId, clerkSessionId: context.clerkSessionId,
        }, now)) throw unavailableCode();
    if (await transaction.patientAccountPairing.findFirst({
      where: {
        claimantUserId: claimant.id, boundAt: { not: null },
        expiresAt: { gt: now }, consumedAt: null, cancelledAt: null,
      }, select: { id: true },
    })) {
      throw new AppError("Cancel your current counter connection before using a new code.", 409);
    }
    const target = await transaction.patient.findFirst({
      where: { id: pairing.targetPatientId, user: CLAIMABLE_SHELL_USER },
      include: { user: { include: { role: true } } },
    });
    if (!target || await transaction.archive.findFirst({
      where: { entityType: "PATIENT", entityId: target.id, restoredAt: null },
      select: { id: true },
    })) throw unavailableCode();

    const resolvedSinceIssue = await transaction.patientRecordClaim.findFirst({
      where: {
        status: { in: ["DISMISSED", "REJECTED"] },
        updatedAt: { gte: pairing.createdAt },
        OR: [{ targetPatientId: target.id }, { claimantUserId: claimant.id }],
      }, select: { id: true },
    });
    if (resolvedSinceIssue) throw unavailableCode();
    const pending = await transaction.patientRecordClaim.findMany({
      where: { claimantUserId: claimant.id, status: "PENDING" }, take: 2,
    });
    if (pending.length > 1 || (pending[0] && pending[0].targetPatientId !== target.id)) {
      throw new AppError("Resolve your pending request before using a new code.", 409);
    }
    const claim = pending[0] ?? null;
    if (pairing.legacyClaimId && (!claim || claim.id !== pairing.legacyClaimId ||
        claim.updatedAt.getTime() !== pairing.legacyClaimUpdatedAt?.getTime())) {
      throw unavailableCode();
    }
    if (claim) {
      const locked = await transaction.$queryRaw`
        SELECT "id" FROM "PatientRecordClaim"
        WHERE "id" = ${claim.id}::uuid FOR UPDATE
      `;
      if (!locked.length) throw unavailableCode();
    }
    if (pairing.registrationAppointmentId) {
      await assertAutomaticScope(transaction, pairing, target, now);
    } else if (pairing.automaticUntil) {
      throw unavailableCode();
    }

    const bindingTime = currentTime();
    if (pairing.expiresAt <= bindingTime ||
        pairing.registrationAppointmentId && pairing.automaticUntil <= bindingTime) {
      throw unavailableCode();
    }
    const changed = await transaction.patientAccountPairing.updateMany({
      where: {
        id: pairing.id, codeHash, boundAt: null, consumedAt: null,
        cancelledAt: null, expiresAt: { gt: bindingTime },
      },
      data: {
        claimantUserId: claimant.id, clerkUserId: context.clerkUserId,
        clerkSessionId: context.clerkSessionId, boundAt: bindingTime,
        legacyClaimId: claim?.id ?? null,
        legacyClaimUpdatedAt: claim?.updatedAt ?? null,
      },
    });
    if (changed.count !== 1) throw unavailableCode();
    await audit({
      database: transaction,
      actorUserId: context.actorUserId, ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      action: "PATIENT_ACCOUNT_PAIRING_BOUND", entityType: "PATIENT_ACCOUNT_PAIRING",
      entityId: pairing.id,
      newValues: {
        targetPatientId: target.id, claimantUserId: claimant.id,
        legacyClaimId: claim?.id ?? null,
      },
    });
    if (pairing.registrationAppointmentId) {
      const transferTime = currentTime();
      if (transferTime >= pairing.automaticUntil) throw unavailableCode();
      const connection = await transferCounterPatient({
        transaction, pairing: { ...pairing, legacyClaimId: null },
        claimant, target, now: transferTime, context, audit,
        mode: "SAME_REGISTRATION_CODE",
      });
      return { pairing: { id: pairing.id, status: "CONSUMED", expiresAt: pairing.expiresAt }, connection };
    }
    const activeInitiator = await transaction.oPDStaff.findFirst({
      where: {
        userId: pairing.initiatedByUserId, isActive: true,
        user: { status: "ACTIVE", deletedAt: null, role: { code: "OPD_STAFF", isActive: true } },
      },
      select: { userId: true },
    });
    if (activeInitiator) {
      await transaction.notification.create({
        data: {
          userId: activeInitiator.userId, type: "GENERAL", channel: "IN_APP", status: "SENT",
          title: "Patient record link awaiting verification",
          message: "The patient entered the record link code. Check their physical ID to complete the connection.",
          sentAt: bindingTime,
          deduplicationKey: `staff:pairing-bound:${pairing.id}:${activeInitiator.userId}`,
        },
      });
    }
    return { pairing: { id: pairing.id, status: "BOUND", expiresAt: pairing.expiresAt } };
  }), "pairing:0|contextUser:1");
  const result = await bind(candidate?.id, context);
  if (result.pairing.status === "BOUND") publishDataChanged();
  return result;
}
