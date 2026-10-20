import { AppError } from "../common/utils/AppError.js";
import { offlineRegistrationPayloadSchema, offlineRegistrationResolutionSchema,
  offlineRegistrationReviewIdentitySchema } from "../common/validators/offlineRegistrationSchemas.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
import { authorizeOfflinePersonnel } from "./offlinePersonnelService.js";
import { readOfflineStagedPayload } from "./offlineCaptureApplicationService.js";
import { transitionOfflineActionReceipt } from "./offlineActionReceiptService.js";
import { revalidateOfflineApplicationAuthority } from "../security/offlineCaptureAuthority.js";
import { hashOfflinePayload } from "../security/offlineReceiptPolicy.js";
import { createWalkInPatient, findWalkInDuplicateCandidates } from "./walkInService.js";

const duplicateCode = "WALK_IN_DUPLICATE_CANDIDATES";
const needsReviewCode = "OFFLINE_REGISTRATION_DUPLICATE";

function fail(code, message, status = 409) {
  throw new AppError(message, status, { code });
}

function minimizedCandidate(candidate) {
  return {
    patientId: candidate.id,
    name: [candidate.firstName, candidate.middleName, candidate.lastName, candidate.suffix].filter(Boolean).join(" "),
    dateOfBirth: candidate.dateOfBirth.toISOString().slice(0, 10),
    contactNumberSuffix: candidate.contactNumber.slice(-4),
  };
}

function receiptIdentity(receipt) {
  return { userId: receipt.ownerUserId, deviceId: receipt.deviceId, actionId: receipt.actionId };
}

function originalPatient(receipt, rawPayload) {
  if (receipt.kind !== "patient.registration" || hashOfflinePayload(rawPayload) !== receipt.payloadHash) {
    fail("OFFLINE_REGISTRATION_CONTENT_MISMATCH", "The original registration draft no longer matches its receipt.");
  }
  return offlineRegistrationPayloadSchema.parse(rawPayload).patient;
}

async function readReviewReceipt(tx, auth, identity) {
  const locked = await tx.$queryRaw`SELECT "id" FROM "OfflineActionReceipt"
    WHERE "ownerUserId"=${auth.userId}::uuid AND "deviceId"=${identity.deviceId}::uuid
      AND "actionId"=${identity.actionId}::uuid FOR SHARE`;
  if (!locked.length) fail("OFFLINE_RECEIPT_NOT_FOUND", "This registration review is unavailable.", 404);
  const receipt = await tx.offlineActionReceipt.findUniqueOrThrow({ where: { id: locked[0].id } });
  if (receipt.kind !== "patient.registration" || receipt.state !== "NEEDS_REVIEW"
      || receipt.reasonCode !== needsReviewCode) {
    fail("OFFLINE_REGISTRATION_REVIEW_UNAVAILABLE", "This registration is not waiting for duplicate review.");
  }
  const grant = await revalidateOfflineApplicationAuthority(tx, receipt);
  if (grant.roleCode !== "OPD_STAFF") fail("OFFLINE_REGISTRATION_REVIEW_FORBIDDEN", "Only the original OPD Staff registration can be reviewed.", 403);
  const patient = originalPatient(receipt, await readOfflineStagedPayload(tx, receipt));
  return { receipt, patient };
}

// The offline capture has already passed signature, role, grant and payload
// checks. This adapter intentionally creates a patient only; visits, queue,
// invitations and account links remain outside this transaction.
export async function applyOfflineRegistration(tx, receipt, rawPayload) {
  const patient = originalPatient(receipt, rawPayload);
  try {
    const created = await createWalkInPatient(tx, patient, { actorUserId: receipt.ownerUserId });
    return { state: "APPLIED", effect: async () => ({ patientId: created.id }) };
  } catch (error) {
    if (!(error instanceof AppError) || error.details?.code !== duplicateCode) throw error;
    return { state: "NEEDS_REVIEW", reasonCode: needsReviewCode };
  }
}

// Plan 16's review transport can call this transaction-safe projection. It
// recomputes current matches without changing the immutable captured payload.
export async function getOfflineRegistrationReview(database, rawAuth, rawIdentity, { clock = () => new Date() } = {}) {
  const identity = offlineRegistrationReviewIdentitySchema.parse(rawIdentity);
  return database.$transaction(async (tx) => {
    const reviewer = await authorizeOfflinePersonnel(tx, rawAuth, clock());
    if (reviewer.role !== "OPD_STAFF") fail("OFFLINE_REGISTRATION_REVIEW_FORBIDDEN", "OPD Staff access is required.", 403);
    const { receipt, patient } = await readReviewReceipt(tx, reviewer, identity);
    const candidates = await findWalkInDuplicateCandidates(tx, patient);
    return {
      receiptId: receipt.id,
      actionId: receipt.actionId,
      state: receipt.state,
      candidates: candidates.map(minimizedCandidate),
    };
  });
}

// Plan 16 owns the UI and online route. Keep its decision seam narrow, fully
// transactional and idempotent so a lost response cannot create a second row.
export async function resolveOfflineRegistration(database, rawAuth, rawInput, { clock = () => new Date() } = {}) {
  const input = offlineRegistrationResolutionSchema.parse(rawInput);
  return runSerializableTransaction(database, async (tx) => {
    const now = clock();
    const reviewer = await authorizeOfflinePersonnel(tx, rawAuth, now);
    if (reviewer.role !== "OPD_STAFF") fail("OFFLINE_REGISTRATION_REVIEW_FORBIDDEN", "OPD Staff access is required.", 403);
    const receipt = await tx.offlineActionReceipt.findFirst({ where: {
      ownerUserId: reviewer.userId, deviceId: input.deviceId, actionId: input.actionId,
    } });
    if (!receipt || receipt.kind !== "patient.registration") fail("OFFLINE_RECEIPT_NOT_FOUND", "This registration review is unavailable.", 404);

    const resolutionCode = input.resolution.decision === "EXISTING_PATIENT"
      ? "OFFLINE_REGISTRATION_EXISTING_PATIENT" : "OFFLINE_REGISTRATION_DIFFERENT_PERSON";
    let appliedDecision = false;
    const resolved = await transitionOfflineActionReceipt(tx, {
      ...receiptIdentity(receipt), actorUserId: reviewer.userId, state: "RESOLVED", resolutionCode, now,
    }, async (lockedTx, lockedReceipt) => {
      if (lockedReceipt.state !== "NEEDS_REVIEW" || lockedReceipt.reasonCode !== needsReviewCode) {
        fail("OFFLINE_REGISTRATION_REVIEW_UNAVAILABLE", "This registration is not waiting for duplicate review.");
      }
      if (input.expectedReceiptUpdatedAt && lockedReceipt.updatedAt.toISOString() !== input.expectedReceiptUpdatedAt) {
        fail("OFFLINE_REVIEW_VERSION_CHANGED", "This review item changed. Refresh its current state before deciding.");
      }
      const grant = await revalidateOfflineApplicationAuthority(lockedTx, lockedReceipt);
      if (grant.roleCode !== "OPD_STAFF") fail("OFFLINE_REGISTRATION_REVIEW_FORBIDDEN", "Only OPD Staff registrations can be resolved.", 403);
      const patient = originalPatient(lockedReceipt, await readOfflineStagedPayload(lockedTx, lockedReceipt));
      if (input.resolution.decision === "EXISTING_PATIENT") {
        const candidates = await findWalkInDuplicateCandidates(lockedTx, patient);
        if (!candidates.some((candidate) => candidate.id === input.resolution.existingPatientId)) {
          fail("OFFLINE_REGISTRATION_CANDIDATE_STALE", "That patient is no longer a duplicate candidate. Review the current matches.");
        }
        appliedDecision = true;
        return { patientId: input.resolution.existingPatientId };
      }
      const created = await createWalkInPatient(lockedTx, patient, {
        confirmedNewPerson: true,
        actorUserId: reviewer.userId,
      });
      appliedDecision = true;
      return { patientId: created.id };
    });

    if (resolved.resolutionCode !== resolutionCode
        || (input.resolution.decision === "EXISTING_PATIENT" && resolved.canonicalPatientId !== input.resolution.existingPatientId)) {
      fail("OFFLINE_RECEIPT_STATE_CONFLICT", "This registration already has a different recorded outcome.");
    }
    if (input.resolutionId) {
      if (appliedDecision) await tx.auditTrail.create({ data: { actorUserId: reviewer.userId,
        action: "OFFLINE_REGISTRATION_DECISION", entityType: "OFFLINE_ACTION", entityId: receipt.id,
        newValues: { resolutionId: input.resolutionId, decision: input.resolution.decision,
          canonicalPatientId: resolved.canonicalPatientId, expectedReceiptUpdatedAt: input.expectedReceiptUpdatedAt ?? null } } });
      else {
        const prior = await tx.auditTrail.findFirst({ where: { action: "OFFLINE_REGISTRATION_DECISION",
          entityType: "OFFLINE_ACTION", entityId: receipt.id }, select: { newValues: true } });
        if (prior?.newValues?.resolutionId !== input.resolutionId
            || prior.newValues.decision !== input.resolution.decision) {
          fail("OFFLINE_RECEIPT_STATE_CONFLICT", "This registration already has a different recorded decision.");
        }
      }
    }
    return {
      receiptId: resolved.id,
      actionId: resolved.actionId,
      state: resolved.state,
      resolutionCode: resolved.resolutionCode,
      canonicalPatientId: resolved.canonicalPatientId,
      resolvedAt: resolved.resolvedAt?.toISOString() ?? null,
    };
  }, { retryDelayMs: 10 });
}
