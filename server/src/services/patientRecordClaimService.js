import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { updatePatientProfileSchema } from "../common/validators/patientSchemas.js";
import { z } from "zod";
import { patientSearchTokens } from "../common/utils/patientSearch.js";
import {
  lockUserForUpdate,
  runSerializableTransaction,
} from "../common/utils/transaction.js";
import { writeAuditTrail } from "./auditService.js";
import { notifyRecordClaimSubmitted } from "./staffNotificationService.js";
import {
  CLAIMABLE_SHELL_USER,
  auditMatchSurfaced,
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

export function serializeClaimForStaff(claim) {
  const patient = claim.target;

  return {
    id: claim.id,
    status: claim.status,
    matchReason: claim.matchReason,
    submittedAt: claim.submittedAt.toISOString(),
    reviewedAt: claim.reviewedAt?.toISOString() ?? null,
    resolvedAt: claim.resolvedAt?.toISOString() ?? null,
    reviewedBy: claim.reviewedBy ? {
      userId: claim.reviewedBy.id,
      name: claim.reviewedBy.opdStaff
        ? fullName(claim.reviewedBy.opdStaff)
        : claim.reviewedBy.email,
    } : null,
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

export const staffClaimInclude = {
  claimant: { select: { id: true, email: true, createdAt: true } },
  reviewedBy: {
    select: {
      id: true, email: true,
      opdStaff: { select: { firstName: true, middleName: true, lastName: true, suffix: true } },
    },
  },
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
    orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
  });

  return claims.map(serializeClaimForPatient);
}

/** Looks up eligible records without creating a patient profile or a request. */
export async function findMyRecordClaimMatches(context, input) {
  const userId = context.actorUserId;
  return runSerializableTransaction(prisma, async (transaction) => {
    await lockUserForUpdate(transaction, userId);
    const claimant = await transaction.user.findUnique({
      where: { id: userId },
      include: { patient: true, role: true },
    });
    if (!claimant || claimant.role.code !== "PATIENT") {
      throw new AppError("Only a patient account can request a record connection.", 403);
    }
    if (claimant.patient) {
      throw new AppError(
        "Your account already has a patient record. Ask OPD staff to review your records at the counter.",
        409,
      );
    }
    const pending = await transaction.patientRecordClaim.findFirst({
      where: { claimantUserId: userId, status: "PENDING" },
      select: { id: true },
    });
    if (pending) {
      throw new AppError(
        "Your request to link an existing hospital record is still being verified at the OPD counter.",
        409,
        { code: "PATIENT_RECORD_CLAIM_PENDING", claimId: pending.id },
      );
    }
    const candidates = await findClaimCandidates(transaction, {
      ...input,
      excludeForClaimantUserId: userId,
    });
    await auditMatchSurfaced({ ...context, database: transaction }, candidates.length);
    return candidates.map((candidate) => maskCandidate(candidate, input));
  });
}

/**
 * Opens a claim on a counter-created record.
 * @param context - Audit context for the claimant's request.
 * @param input - Target patient record and the identity the claimant submitted.
 * @returns The pending claim.
 */
async function submitRecordClaimInTransaction(transaction, context, input, { fromProfile = false } = {}) {
  const userId = context.actorUserId;
    await lockUserForUpdate(transaction, userId);

    const claimant = await transaction.user.findUnique({
      where: { id: userId },
      include: { patient: true, role: true },
    });

    if (!claimant || claimant.role.code !== "PATIENT") {
      throw new AppError("Only a patient account can claim a record.", 403);
    }

    // Current profiles use the saved-profile request. This never merges clinical records.
    if (claimant.patient && !fromProfile) {
      throw new AppError(
        "Your account already has a patient record. Ask OPD staff to review your records at the counter.",
        409,
      );
    }

    const existingPending = await transaction.patientRecordClaim.findFirst({
      where: { claimantUserId: userId, status: "PENDING" },
    });

    if (existingPending) {
      if (fromProfile) return existingPending;
      throw new AppError(
        "You already have a record link request waiting for verification.",
        409,
      );
    }

    if (fromProfile) {
      // Database optional fields use null; the signup validator accepts omitted fields.
      const profile = claimant.patient
        ? Object.fromEntries(Object.entries(claimant.patient).filter(([, value]) => value !== null))
        : claimant.pendingPatientProfile;
      const saved = updatePatientProfileSchema.safeParse(profile);
      if (!saved.success) {
        throw new AppError(
          "Complete your patient details first so OPD staff can find your previous hospital record.",
          409,
          { code: "PATIENT_SIGNUP_DETAILS_REQUIRED" },
        );
      }
      // The body may select a candidate; identity comes only from this account's saved profile.
      input = { ...saved.data, targetPatientId: input.targetPatientId };
    }

    /* Re-derived from the submitted identity rather than trusted from the
       request: a client that could name its own target could claim any record
       whose id it guessed, and the match is the only reason this record is on
       offer at all. */
    const candidates = await findClaimCandidates(transaction, {
      firstName: input.firstName,
      lastName: input.lastName,
      dateOfBirth: input.dateOfBirth,
      // Saved-profile requests must use the same exact identity as header eligibility.
      ...(fromProfile ? {} : { contactNumber: input.contactNumber }),
      excludeForClaimantUserId: userId,
    });
    if (fromProfile && !input.targetPatientId && candidates.length > 1) {
      await auditMatchSurfaced({ ...context, database: transaction }, candidates.length);
      return { matchCandidates: candidates.map((candidate) => maskCandidate(candidate, input)) };
    }
    const candidate = input.targetPatientId
      ? candidates.find((entry) => entry.patient.id === input.targetPatientId)
      : fromProfile && candidates.length === 1 ? candidates[0] : null;

    if (!candidate) {
      throw new AppError(
        fromProfile
          ? "We could not find an available hospital record matching your saved details. Ask OPD staff for help at the counter."
          : "That hospital record is no longer available to link. Complete your profile, or ask OPD staff for help.",
        409,
        fromProfile ? { code: "PATIENT_RECORD_MATCH_NOT_FOUND" } : undefined,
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

    const submissionEvent = await writeAuditTrail({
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

    await notifyRecordClaimSubmitted(transaction, submissionEvent);

    return savedClaim;
}

export async function submitRecordClaim(context, input) {
  const claim = await runSerializableTransaction(prisma,
    (transaction) => submitRecordClaimInTransaction(transaction, context, input));
  return serializeClaimForPatient(claim);
}

export async function submitRecordClaimFromProfile(context, input = {}) {
  const result = await runSerializableTransaction(prisma,
    (transaction) => submitRecordClaimInTransaction(transaction, context, input, { fromProfile: true }));
  if (result.matchCandidates) {
    throw new AppError(
      "More than one hospital record matches your saved details. Choose the record you want OPD staff to review.",
      409,
      { code: "PATIENT_RECORD_MATCH_FOUND", candidates: result.matchCandidates },
    );
  }
  return serializeClaimForPatient(result);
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
 * @returns Claims with both identities, newest submission first.
 */
export async function listRecordClaims({ status = "PENDING", search, pageSize, cursor } = {}) {
  const where = {
    // Direct counter connections have no submitted identity but remain history.
    // Only a dismissal without a submission belongs solely in duplicate follow-up.
    NOT: { status: "DISMISSED", submittedFullName: null },
    ...(status === "ALL" ? {} : {
      status: status === "HISTORY"
        ? { in: ["APPROVED", "REJECTED", "DISMISSED"] }
        : status,
    }),
    ...buildClaimSearchWhere(search),
  };
  let pageWhere = where;
  if (cursor) {
    const id = decodeClaimCursor(cursor);
    const previous = await prisma.patientRecordClaim.findFirst({
      where: { AND: [where, { id }] },
      select: { id: true, submittedAt: true },
    });
    if (!previous) throw invalidClaimCursor();
    pageWhere = { AND: [where, {
      OR: [
        { submittedAt: { lt: previous.submittedAt } },
        { submittedAt: previous.submittedAt, id: { lt: previous.id } },
      ],
    }] };
  }
  const claims = await prisma.patientRecordClaim.findMany({
    where: pageWhere,
    include: staffClaimInclude,
    orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
    take: pageSize ? pageSize + 1 : 100,
  });

  if (!pageSize) return claims.map(serializeClaimForStaff);
  const page = claims.slice(0, pageSize);
  const hasMore = claims.length > pageSize;
  return {
    claims: page.map(serializeClaimForStaff),
    hasMore,
    nextCursor: hasMore
      ? Buffer.from(JSON.stringify({ version: 1, id: page.at(-1).id })).toString("base64url")
      : null,
  };
}

const claimCursorSchema = z.object({ version: z.literal(1), id: z.string().uuid() }).strict();

function invalidClaimCursor() {
  return new AppError("Record link page cursor is invalid. Start at the first page.", 400);
}

function decodeClaimCursor(cursor) {
  try {
    return claimCursorSchema.parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"))).id;
  } catch {
    throw invalidClaimCursor();
  }
}

function buildClaimSearchWhere(search) {
  const tokens = patientSearchTokens(search);
  return tokens.length ? {
    AND: tokens.map((token) => {
      const contains = { contains: token, mode: "insensitive" };
      return { OR: [
        { submittedFullName: contains },
        { claimant: { email: contains } },
        { target: { OR: [
          { firstName: contains }, { middleName: contains }, { lastName: contains },
        ] } },
      ] };
    }),
  } : {};
}

export async function listPendingRecordClaimsForTarget(targetPatientId) {
  const target = await prisma.patient.findUnique({
    where: { id: targetPatientId }, select: { id: true },
  });
  if (!target) throw new AppError("Patient record not found.", 404);
  const claims = await prisma.patientRecordClaim.findMany({
    where: { targetPatientId, status: "PENDING" },
    include: staffClaimInclude,
    orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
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
