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

/* Linking a patient to the record the OPD counter already created for them.
 *
 * The whole point of this module is that it is the ONLY way a counter-created
 * record changes hands, and that the change is never automatic. A patient asks;
 * an OPD staff member checks a physical ID at the counter and decides. Nothing
 * here approves anything on its own.
 *
 * On approval the Patient row moves to the account the patient signed up with,
 * rather than the Clerk identity moving onto the shell. Appointments, queue
 * entries, priority requests and medical requests all reference Patient.id, so
 * they follow for free; notifications are the only thing keyed to the user, and
 * one updateMany carries them across. Going the other way would mean releasing
 * and re-taking two unique columns in the right order, changing the id every
 * request is authenticated as, and leaving the claim row pointing at a retired
 * account.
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

/**
 * Links a verified patient to the record the counter created for them.
 * @param context - Audit context for the reviewing staff member.
 * @param claimId - Claim being approved.
 * @param note - Optional note from the reviewer.
 * @returns The approved claim.
 */
export async function approveRecordClaim(context, claimId, note) {
  const result = await runSerializableTransaction(prisma, async (transaction) => {
    const claim = await transaction.patientRecordClaim.findUnique({
      where: { id: claimId },
      include: {
        claimant: {
          select: {
            id: true,
            status: true,
            deletedAt: true,
            accountOrigin: true,
            role: { select: { code: true } },
            patient: { select: { id: true } },
          },
        },
        target: {
          select: {
            id: true,
            userId: true,
            user: {
              select: {
                id: true,
                accountOrigin: true,
                firebaseUid: true,
                status: true,
                deletedAt: true,
              },
            },
          },
        },
      },
    });

    /* Everything below is re-checked here rather than when the list was drawn.
       A clerk can have the page open for an hour, and in that time the claimant
       could have completed a profile, the record could have been claimed by
       someone else, or either account could have been suspended. */
    if (!claim) {
      throw new AppError("Record link request not found.", 404);
    }

    if (claim.status !== "PENDING") {
      throw new AppError("This request has already been reviewed.", 409);
    }

    if (claim.claimant.status !== "ACTIVE" || claim.claimant.deletedAt) {
      throw new AppError("The requesting account is no longer active.", 409);
    }

    if (claim.claimant.role.code !== "PATIENT") {
      throw new AppError("The requesting account is not a patient account.", 409);
    }

    if (claim.claimant.accountOrigin !== "SELF_SIGNUP") {
      throw new AppError(
        "The requesting account is not an online patient account.",
        409,
      );
    }

    if (claim.claimant.patient) {
      throw new AppError(
        "The requesting account already has its own patient record. Linking would leave two records for one person, which staff must reconcile manually.",
        409,
      );
    }

    const shell = claim.target.user;

    if (
      shell.accountOrigin !== "STAFF_REGISTERED" ||
      shell.firebaseUid ||
      shell.status !== "ACTIVE" ||
      shell.deletedAt
    ) {
      throw new AppError(
        "This hospital record has already been linked to an account.",
        409,
      );
    }

    const now = new Date();

    // 1. The record changes hands. Patient.userId is unique and the claimant
    //    has no record of their own, so nothing collides.
    await transaction.patient.update({
      where: { id: claim.target.id },
      data: { userId: claim.claimant.id },
    });

    // 2. Queue and appointment notifications raised at the counter are the only
    //    other thing keyed to the retired account. Without this the patient
    //    would open a linked record with an empty notification history.
    await transaction.notification.updateMany({
      where: { userId: shell.id },
      data: { userId: claim.claimant.id },
    });

    // 3. Retire the shell. Its synthetic email is already unique per
    //    registration, so nothing has to be renamed to free it.
    await transaction.userSession.deleteMany({ where: { userId: shell.id } });
    await transaction.user.update({
      where: { id: shell.id },
      data: { status: "ARCHIVED", deletedAt: now },
    });

    /* 4. accountOrigin stays SELF_SIGNUP: this login really was created by
          self-signup, and marking it STAFF_REGISTERED would make it look like a
          claimable shell to every predicate in patientMatchService. */
    await transaction.user.update({
      where: { id: claim.claimant.id },
      data: { claimedAt: now },
    });

    const updated = await transaction.patientRecordClaim.update({
      where: { id: claim.id },
      data: {
        status: "APPROVED",
        reviewedById: context.actorUserId,
        reviewedAt: now,
        reviewNote: note || null,
        resolvedAt: now,
        previousPatientUserId: shell.id,
      },
      include: staffClaimInclude,
    });

    // 5. The record now belongs to somebody, so every other request for it is
    //    answered. Leaving them pending would offer a second clerk an approval
    //    that could no longer be valid.
    await transaction.patientRecordClaim.updateMany({
      where: {
        targetPatientId: claim.target.id,
        status: "PENDING",
        id: { not: claim.id },
      },
      data: {
        status: "REJECTED",
        reviewedById: context.actorUserId,
        reviewedAt: now,
        reviewNote: "This record was linked to another account.",
        resolvedAt: now,
      },
    });

    await transaction.notification.create({
      data: {
        userId: claim.claimant.id,
        type: "GENERAL",
        channel: "IN_APP",
        status: "SENT",
        title: "Hospital record linked",
        message:
          "OPD staff confirmed your identity. Your existing hospital record and visit history are now available in your account.",
        sentAt: now,
      },
    });

    await writeAuditTrail({
      database: transaction,
      ...context,
      action: "PATIENT_RECORD_CLAIM_APPROVED",
      entityType: "PATIENT_RECORD_CLAIM",
      entityId: updated.id,
      oldValues: { patientUserId: shell.id },
      newValues: {
        patientId: claim.target.id,
        patientUserId: claim.claimant.id,
        note: note || null,
      },
    });

    return {
      claim: updated,
      shellUserId: shell.id,
      patientId: claim.target.id,
      claimantUserId: claim.claimant.id,
    };
  });

  return serializeClaimForStaff(result.claim);
}

/**
 * Refuses a record link request.
 * @param context - Audit context for the reviewing staff member.
 * @param claimId - Claim being rejected.
 * @param note - Reason shown to the patient.
 * @returns The rejected claim.
 */
export async function rejectRecordClaim(context, claimId, note) {
  const claim = await runSerializableTransaction(prisma, async (transaction) => {
    const existing = await transaction.patientRecordClaim.findUnique({
      where: { id: claimId },
      select: { id: true, status: true, claimantUserId: true },
    });

    if (!existing) {
      throw new AppError("Record link request not found.", 404);
    }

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
      newValues: { targetPatientId: updated.targetPatientId, note },
    });

    return updated;
  });

  return serializeClaimForStaff(claim);
}

export { maskCandidate };
