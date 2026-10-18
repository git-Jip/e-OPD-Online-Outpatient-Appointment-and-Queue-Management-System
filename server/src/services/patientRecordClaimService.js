import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import {
  lockUserForUpdate,
  runSerializableTransaction,
} from "../common/utils/transaction.js";
import { writeAuditTrail } from "./auditService.js";
import {
  CLAIMABLE_SHELL_USER,
  findClaimCandidates,
  flagSuspectedDuplicates,
  maskCandidate,
} from "./patientMatchService.js";

/* Request retrieval, withdrawal and refusal stay here. The only ownership
 * transfer now lives in patientAccountConnectionService and requires a bound
 * patient session plus the staff member's in-person decision.
 */

function fullName(patient) {
  return [patient.firstName, patient.middleName, patient.lastName, patient.suffix]
    .filter(Boolean)
    .join(" ");
}

function serializeClaimForPatient(claim) {
  return {
    id: claim.id,
    status: claim.status,
    matchReason: claim.matchReason,
    submittedAt: claim.submittedAt.toISOString(),
    reviewedAt: claim.reviewedAt?.toISOString() ?? null,
    // The staff note is the patient's only explanation of a rejection, so it
    // travels with the claim. Approvals rarely carry one.
    reviewNote: claim.reviewNote,
    targetPatientId: claim.targetPatientId,
  };
}

function submittedIdentity(claim) {
  // A row that only ever recorded a dismissal carries no submission.
  if (!claim.submittedFullName) {
    return null;
  }

  return {
    fullName: claim.submittedFullName,
    contactNumber: claim.submittedContactNumber,
    dateOfBirth: claim.submittedDateOfBirth.toISOString().slice(0, 10),
  };
}

function serializeClaimForStaff(claim) {
  const patient = claim.target;

  return {
    id: claim.id,
    status: claim.status,
    matchReason: claim.matchReason,
    submittedAt: claim.submittedAt.toISOString(),
    reviewedAt: claim.reviewedAt?.toISOString() ?? null,
    reviewNote: claim.reviewNote,
    /* Two identities side by side. A clerk comparing a physical ID needs both
       columns: what the person online typed, frozen at the moment they asked,
       and what the counter recorded when the record was created. */
    claimant: {
      userId: claim.claimant.id,
      email: claim.claimant.email,
      accountCreatedAt: claim.claimant.createdAt.toISOString(),
      submitted: submittedIdentity(claim),
    },
    record: {
      patientId: patient.id,
      name: fullName(patient),
      contactNumber: patient.contactNumber,
      dateOfBirth: patient.dateOfBirth.toISOString().slice(0, 10),
      gender: patient.gender,
      addressLine: patient.addressLine,
      registeredAt: patient.createdAt.toISOString(),
      lastVisitDate:
        patient.appointments[0]?.appointmentDate.toISOString().slice(0, 10) ??
        null,
      visitCount: patient._count.appointments,
      isClaimable:
        patient.user.accountOrigin === "STAFF_REGISTERED" &&
        !patient.user.firebaseUid &&
        patient.user.status === "ACTIVE" &&
        !patient.user.deletedAt,
    },
  };
}

const staffClaimInclude = {
  claimant: { select: { id: true, email: true, createdAt: true } },
  target: {
    include: {
      user: {
        select: {
          id: true,
          accountOrigin: true,
          firebaseUid: true,
          status: true,
          deletedAt: true,
        },
      },
      appointments: {
        select: { appointmentDate: true },
        orderBy: { appointmentDate: "desc" },
        take: 1,
      },
      _count: { select: { appointments: true } },
    },
  },
};

/**
 * Lists the claims a patient has opened, so the pending screen can report progress.
 * @param userId - Claimant user id.
 * @returns The claimant's own claims, newest first.
 */
export async function listMyRecordClaims(userId) {
  const claims = await prisma.patientRecordClaim.findMany({
    where: { claimantUserId: userId },
    orderBy: { submittedAt: "desc" },
  });

  return claims.map(serializeClaimForPatient);
}

/**
 * Opens a claim on a counter-created record.
 * @param context - Audit context for the claimant's request.
 * @param input - Target patient record and the identity the claimant submitted.
 * @returns The pending claim.
 */
export async function submitRecordClaim(context, input) {
  const userId = context.actorUserId;

  const claim = await runSerializableTransaction(prisma, async (transaction) => {
    await lockUserForUpdate(transaction, userId);

    const claimant = await transaction.user.findUnique({
      where: { id: userId },
      include: { patient: { select: { id: true } }, role: true },
    });

    if (!claimant || claimant.role.code !== "PATIENT") {
      throw new AppError("Only a patient account can claim a record.", 403);
    }

    /* Once a patient has their own record there is a second record with real
       history, and joining two of those is not something this flow does. */
    if (claimant.patient) {
      throw new AppError(
        "Your account already has a patient record. Ask OPD staff to review your records at the counter.",
        409,
      );
    }

    const existingPending = await transaction.patientRecordClaim.findFirst({
      where: { claimantUserId: userId, status: "PENDING" },
    });

    if (existingPending) {
      throw new AppError(
        "You already have a record link request waiting for verification.",
        409,
      );
    }

    /* Re-derived from the submitted identity rather than trusted from the
       request: a client that could name its own target could claim any record
       whose id it guessed, and the match is the only reason this record is on
       offer at all. */
    const candidates = await findClaimCandidates(transaction, {
      firstName: input.firstName,
      lastName: input.lastName,
      dateOfBirth: input.dateOfBirth,
      contactNumber: input.contactNumber,
      excludeForClaimantUserId: userId,
    });
    const candidate = candidates.find(
      (entry) => entry.patient.id === input.targetPatientId,
    );

    if (!candidate) {
      throw new AppError(
        "That hospital record is no longer available to link. Complete your profile, or ask OPD staff for help.",
        409,
      );
    }

    const submittedFullName = [input.firstName, input.middleName, input.lastName]
      .filter(Boolean)
      .join(" ");

    /* Upsert on the (claimant, target) pair: a record the patient dismissed
       earlier and has now changed their mind about moves back to PENDING on the
       same row rather than stacking a second one. */
    const savedClaim = await transaction.patientRecordClaim.upsert({
      where: {
        claimantUserId_targetPatientId: {
          claimantUserId: userId,
          targetPatientId: candidate.patient.id,
        },
      },
      update: {
        status: "PENDING",
        matchReason: candidate.matchReason,
        submittedFullName,
        submittedContactNumber: input.contactNumber,
        submittedDateOfBirth: input.dateOfBirth,
        submittedAt: new Date(),
        reviewedById: null,
        reviewedAt: null,
        reviewNote: null,
        resolvedAt: null,
      },
      create: {
        claimantUserId: userId,
        targetPatientId: candidate.patient.id,
        matchReason: candidate.matchReason,
        submittedFullName,
        submittedContactNumber: input.contactNumber,
        submittedDateOfBirth: input.dateOfBirth,
      },
    });

    await writeAuditTrail({
      database: transaction,
      ...context,
      action: "PATIENT_RECORD_CLAIM_SUBMITTED",
      entityType: "PATIENT_RECORD_CLAIM",
      entityId: savedClaim.id,
      newValues: {
        targetPatientId: savedClaim.targetPatientId,
        matchReason: savedClaim.matchReason,
      },
    });

    return savedClaim;
  });

  return serializeClaimForPatient(claim);
}

/**
 * Records that a surfaced record is not the claimant's, or withdraws a pending claim.
 * @param context - Audit context for the claimant's request.
 * @param targetPatientId - Record being set aside.
 * @returns The dismissed claim.
 */
export async function dismissRecordClaim(context, targetPatientId) {
  const userId = context.actorUserId;

  const claim = await runSerializableTransaction(prisma, async (transaction) => {
    await lockUserForUpdate(transaction, userId);
    await transaction.$queryRaw`
      SELECT "id" FROM "PatientProfile"
      WHERE "id" = ${targetPatientId}::uuid FOR UPDATE
    `;

    const existing = await transaction.patientRecordClaim.findUnique({
      where: {
        claimantUserId_targetPatientId: {
          claimantUserId: userId,
          targetPatientId,
        },
      },
    });

    if (existing?.status === "APPROVED") {
      throw new AppError(
        "That record has already been linked to your account.",
        409,
      );
    }
    if (existing?.status === "REJECTED") {
      throw new AppError("This request was already refused by OPD staff.", 409);
    }
    if (existing?.status === "DISMISSED") {
      return existing;
    }

    const target = await transaction.patient.findFirst({
      where: { id: targetPatientId, user: CLAIMABLE_SHELL_USER },
      select: { id: true },
    });

    if (!target && !existing) {
      throw new AppError("That hospital record is not available.", 404);
    }

    /* Dismissal is stored rather than just acted on, because it is what stops
       the same record being offered again on the next save. Without the row the
       patient would be asked about it forever. */
    const dismissedClaim = await transaction.patientRecordClaim.upsert({
      where: {
        claimantUserId_targetPatientId: {
          claimantUserId: userId,
          targetPatientId,
        },
      },
      update: { status: "DISMISSED", resolvedAt: new Date() },
      create: {
        claimantUserId: userId,
        targetPatientId,
        status: "DISMISSED",
        resolvedAt: new Date(),
      },
    });

    await transaction.patientAccountPairing.updateMany({
      where: { targetPatientId, consumedAt: null, cancelledAt: null },
      data: { cancelledAt: new Date() },
    });

    /* A strong match that the patient rejects is exactly the case staff need
       to reconcile manually after the patient creates a separate record. */
    await flagSuspectedDuplicates(
      context,
      {
        patientId: null,
        suspects: [{ id: targetPatientId }],
        source: "PATIENT_DISMISSAL",
      },
      transaction,
    );

    await writeAuditTrail({
      database: transaction,
      ...context,
      action: "PATIENT_RECORD_CLAIM_DISMISSED",
      entityType: "PATIENT_RECORD_CLAIM",
      entityId: dismissedClaim.id,
      newValues: { targetPatientId },
    });

    return dismissedClaim;
  });

  return serializeClaimForPatient(claim);
}

/**
 * Lists record link requests for OPD staff review.
 * @param query - Status filter.
 * @returns Claims with both identities, oldest pending first.
 */
export async function listRecordClaims({ status = "PENDING" } = {}) {
  const claims = await prisma.patientRecordClaim.findMany({
    where: status === "ALL" ? {} : { status },
    include: staffClaimInclude,
    // Pending work is a queue, so the longest wait comes first. Reviewed rows
    // are history, where the most recent decision is the interesting one.
    orderBy: { submittedAt: status === "PENDING" ? "asc" : "desc" },
    take: 100,
  });

  return claims.map(serializeClaimForStaff);
}

export async function listPendingRecordClaimsForTarget(targetPatientId) {
  const target = await prisma.patient.findUnique({
    where: { id: targetPatientId }, select: { id: true },
  });
  if (!target) throw new AppError("Patient record not found.", 404);
  const claims = await prisma.patientRecordClaim.findMany({
    where: { targetPatientId, status: "PENDING" },
    include: staffClaimInclude,
    orderBy: { submittedAt: "asc" },
  });
  return claims.map(serializeClaimForStaff);
}

/**
 * Refuses a record link request.
 * @param context - Audit context for the reviewing staff member.
 * @param claimId - Claim being rejected.
 * @param note - Reason shown to the patient.
 * @returns The rejected claim.
 */
export async function rejectRecordClaim(context, claimId, note, targetPatientId = null) {
  const claim = await runSerializableTransaction(prisma, async (transaction) => {
    const initial = await transaction.patientRecordClaim.findUnique({
      where: { id: claimId },
      select: { id: true, targetPatientId: true },
    });
    if (!initial || (targetPatientId && initial.targetPatientId !== targetPatientId)) {
      throw new AppError("Record link request not found.", 404);
    }
    await transaction.$queryRaw`
      SELECT "id" FROM "PatientProfile"
      WHERE "id" = ${initial.targetPatientId}::uuid FOR UPDATE
    `;
    const target = await transaction.patient.findFirst({
      where: { id: initial.targetPatientId, user: CLAIMABLE_SHELL_USER },
      select: { userId: true },
    });
    if (!target) throw new AppError("This counter record is no longer available.", 409);
    const existing = await transaction.patientRecordClaim.findUnique({
      where: { id: claimId },
      select: { id: true, status: true, claimantUserId: true, targetPatientId: true },
    });

    if (existing.status !== "PENDING") {
      throw new AppError("This request has already been reviewed.", 409);
    }

    const now = new Date();
    const updated = await transaction.patientRecordClaim.update({
      where: { id: existing.id },
      data: {
        status: "REJECTED",
        reviewedById: context.actorUserId,
        reviewedAt: now,
        reviewNote: note,
        resolvedAt: now,
      },
      include: staffClaimInclude,
    });

    await transaction.patientAccountPairing.updateMany({
      where: { targetPatientId: existing.targetPatientId, consumedAt: null, cancelledAt: null },
      data: { cancelledAt: now },
    });

    await transaction.notification.create({
      data: {
        userId: existing.claimantUserId,
        type: "GENERAL",
        channel: "IN_APP",
        status: "SENT",
        title: "Record link request not approved",
        message: `OPD staff could not confirm the record belongs to you: ${note} You can continue setting up your profile as a new patient.`,
        sentAt: now,
      },
    });

    await writeAuditTrail({
      database: transaction,
      ...context,
      action: "PATIENT_RECORD_CLAIM_REJECTED",
      entityType: "PATIENT_RECORD_CLAIM",
      entityId: updated.id,
      newValues: {
        targetPatientId: updated.targetPatientId,
        claimantUserId: existing.claimantUserId,
        formerShellUserId: target.userId,
        note,
      },
    });

    return updated;
  });

  return serializeClaimForStaff(claim);
}

export { maskCandidate };

export async function escalateRecordClaim(context, claimId, reason, targetPatientId) {
  const claim = await prisma.patientRecordClaim.findUnique({
    where: { id: claimId },
    select: { id: true, targetPatientId: true, status: true },
  });
  if (!claim || claim.targetPatientId !== targetPatientId) {
    throw new AppError("Record link request not found.", 404);
  }
  if (claim.status !== "PENDING") {
    throw new AppError("Only a pending record link request can be escalated.", 409);
  }
  const existing = await prisma.auditTrail.findFirst({
    where: { action: "PATIENT_RECORD_CLAIM_ESCALATED", entityType: "PATIENT_RECORD_CLAIM", entityId: claim.id },
    select: { id: true },
  });
  if (existing) return { alreadyEscalated: true };
  await writeAuditTrail({
    ...context, action: "PATIENT_RECORD_CLAIM_ESCALATED",
    entityType: "PATIENT_RECORD_CLAIM", entityId: claim.id,
    newValues: { targetPatientId, reason },
  });
  return { alreadyEscalated: false };
}
