import { protectClinicService } from "../clinic-outage/writerContext.js";
import { identityClient } from "../security/supabaseIdentity.js";
import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { lockUserForUpdate, runSerializableTransaction } from "../common/utils/transaction.js";
import { writeAuditTrail } from "./auditService.js";
import { CLAIMABLE_SHELL_USER } from "./patientMatchService.js";
import { getLegalAcceptedAt, getVerifiedPrimaryEmail } from "./authService.js";
import { transferCounterPatient } from "./patientAccountTransferService.js";

function unavailable() {
  return new AppError("This counter connection is no longer available. Start a new pairing.", 409);
}

export function validPairingSession(session, pairing, now) {
  return session?.id === pairing.clerkSessionId &&
    session.userId === pairing.clerkUserId &&
    session.status === "active" &&
    Number.isFinite(session.expireAt) && session.expireAt * 1000 > now.getTime();
}

/** A physical-ID attestation and live patient session precede one local ownership transaction. */
async function completeAccountPairingClinicImplementation(context, pairingId, input, options = {}) {
  const {
    database = prisma,
    fetchSession = (id) => identityClient.sessions.getSession(id),
    fetchClerkUser = (id) => identityClient.users.getUser(id),
    audit = writeAuditTrail,
    currentTime = () => new Date(),
  } = options;
  if (input.physicalIdChecked !== true) {
    throw new AppError("Confirm the physical ID check before connecting the account.", 400);
  }

  const candidate = await database.patientAccountPairing.findUnique({ where: { id: pairingId } });
  if (!candidate || candidate.initiatedByUserId !== context.actorUserId ||
      !candidate.claimantUserId || !candidate.clerkUserId || !candidate.clerkSessionId ||
      !candidate.boundAt || candidate.consumedAt || candidate.cancelledAt ||
      candidate.expiresAt <= currentTime()) {
    throw unavailable();
  }
  let session;
  let clerkUser;
  try {
    [session, clerkUser] = await Promise.all([
      fetchSession(candidate.clerkSessionId), fetchClerkUser(candidate.clerkUserId),
    ]);
  } catch {
    throw new AppError("Patient account verification is temporarily unavailable.", 503);
  }
  if (!validPairingSession(session, candidate, currentTime()) ||
      clerkUser?.id !== candidate.clerkUserId) throw unavailable();
  const verifiedEmail = getVerifiedPrimaryEmail(clerkUser);
  getLegalAcceptedAt(clerkUser);

  return runSerializableTransaction(database, async (transaction) => {
    await lockUserForUpdate(transaction, candidate.claimantUserId);
    await transaction.$queryRaw`
      SELECT "id" FROM "PatientProfile"
      WHERE "id" = ${candidate.targetPatientId}::uuid FOR UPDATE
    `;
    await transaction.$queryRaw`
      SELECT "id" FROM "PatientAccountPairing"
      WHERE "id" = ${pairingId}::uuid FOR UPDATE
    `;

    const pairing = await transaction.patientAccountPairing.findUnique({ where: { id: pairingId } });
    const staff = await transaction.user.findUnique({
      where: { id: context.actorUserId }, include: { role: true },
    });
    const claimant = await transaction.user.findUnique({
      where: { id: candidate.claimantUserId },
      include: { role: true, patient: { select: { id: true } } },
    });
    const target = await transaction.patient.findUnique({
      where: { id: candidate.targetPatientId },
      include: { user: { include: { role: true } } },
    });
    const now = currentTime();
    if (!pairing || pairing.initiatedByUserId !== context.actorUserId ||
        pairing.claimantUserId !== candidate.claimantUserId ||
        pairing.targetPatientId !== candidate.targetPatientId ||
        pairing.clerkUserId !== candidate.clerkUserId ||
        pairing.clerkSessionId !== candidate.clerkSessionId ||
        !pairing.boundAt || pairing.cancelledAt || pairing.consumedAt ||
        pairing.expiresAt <= now || !validPairingSession(session, pairing, now) ||
        pairing.registrationAppointmentId || pairing.automaticUntil) {
      throw unavailable();
    }
    if (input.expectedLegacyClaimId && pairing.legacyClaimId !== input.expectedLegacyClaimId) {
      throw unavailable();
    }
    const permission = staff && await transaction.rolePermission.findFirst({
      where: { roleId: staff.roleId, permission: { code: "PATIENT_RECORD_CLAIM_REVIEW" } },
      select: { roleId: true },
    });
    if (!staff || staff.status !== "ACTIVE" || staff.deletedAt ||
        staff.role.code !== "OPD_STAFF" || !staff.role.isActive || !permission) {
      throw new AppError("You cannot connect this patient account.", 403);
    }
    if (!claimant || claimant.status !== "ACTIVE" || claimant.deletedAt ||
        claimant.role.code !== "PATIENT" || !claimant.role.isActive ||
        claimant.accountOrigin !== "SELF_SIGNUP" || claimant.patient ||
        claimant.firebaseUid !== `supabase:${pairing.clerkUserId}` ||
        !claimant.emailVerifiedAt || !claimant.termsAcceptedAt ||
        claimant.email.toLowerCase() !== verifiedEmail) {
      throw unavailable();
    }
    if (!target || target.userId === claimant.id ||
        target.user.role.code !== "PATIENT" || !target.user.role.isActive ||
        target.user.accountOrigin !== CLAIMABLE_SHELL_USER.accountOrigin ||
        target.user.firebaseUid !== null || target.user.status !== "ACTIVE" ||
        target.user.deletedAt) {
      throw unavailable();
    }

    const pending = await transaction.patientRecordClaim.findMany({
      where: { claimantUserId: claimant.id, status: "PENDING" },
      take: 2,
    });
    if (pending.length > 1 ||
        (pending[0] && (pending[0].id !== pairing.legacyClaimId ||
          pending[0].targetPatientId !== target.id ||
          pending[0].updatedAt.getTime() !== pairing.legacyClaimUpdatedAt?.getTime())) ||
        (!pending.length && pairing.legacyClaimId)) {
      throw unavailable();
    }
    if (pending[0]) {
      await transaction.$queryRaw`
        SELECT "id" FROM "PatientRecordClaim"
        WHERE "id" = ${pending[0].id}::uuid FOR UPDATE
      `;
      const locked = await transaction.patientRecordClaim.findUnique({ where: { id: pending[0].id } });
      if (!locked || locked.status !== "PENDING" ||
          locked.updatedAt.getTime() !== pairing.legacyClaimUpdatedAt?.getTime()) {
        throw unavailable();
      }
    }
    const resolvedSinceIssue = await transaction.patientRecordClaim.findFirst({
      where: {
        status: { in: ["DISMISSED", "REJECTED"] },
        updatedAt: { gte: pairing.createdAt },
        OR: [{ targetPatientId: target.id }, { claimantUserId: claimant.id }],
      },
      select: { id: true },
    });
    if (resolvedSinceIssue) throw unavailable();
    return transferCounterPatient({
      transaction, pairing, claimant, target, now, context, audit,
      mode: "STAFF_ID_CHECKED", staff, note: input.note ?? null,
    });
  });
}

export const completeAccountPairing = protectClinicService(completeAccountPairingClinicImplementation, "pairing:1|contextUser:0");
