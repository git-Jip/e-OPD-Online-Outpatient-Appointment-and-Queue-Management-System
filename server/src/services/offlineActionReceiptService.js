import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AppError } from "../common/utils/AppError.js";
import { isSerializationConflict } from "../common/utils/transaction.js";
import {
  offlineCaptureEnvelopeSchema, offlineReceiptIdentitySchema, offlineCanonicalResultSchema, offlineReasonCode,
} from "../common/validators/offlineCaptureSchemas.js";
import { assertOfflineActionRole } from "../security/offlineClinicPolicy.js";
import {
  assertOfflineReceiptTransition, hashOfflinePayload, offlineReceiptStates, terminalOfflineReceiptStates,
} from "../security/offlineReceiptPolicy.js";
import { stageOfflineCapture, validateOfflineCapturePayload } from "./offlineActionStagingService.js";

function fail(code, message, status = 409) {
  throw new AppError(message, status, { code });
}

async function receiptTransaction(database, operation) {
  try {
    // Prisma interactive transaction clients do not expose `$transaction`.
    // Reuse them directly so receipt staging, canonical effects, state changes
    // and audit rows stay inside the caller's transaction without nesting.
    if (typeof database.$transaction !== "function") return await operation(database);
    return await database.$transaction(operation);
  }
  catch (error) {
    if (error instanceof AppError || error instanceof z.ZodError) throw error;
    if (isSerializationConflict(error)) {
      // Keep raw database arguments out of HTTP errors, while allowing the
      // enclosing serializable transaction to retry from a fresh snapshot.
      const retry = new AppError("Offline evidence changed during processing. Keep the capture and retry.", 503,
        { code: "OFFLINE_RECEIPT_RETRY" });
      retry.code = "P2034";
      throw retry;
    }
    // Database invocation errors can contain diagnosis/cash arguments. Keep
    // those errors out of the normal HTTP error logger and response.
    throw new AppError("Offline evidence could not be committed.", 503, {
      code: "OFFLINE_RECEIPT_STORAGE_UNAVAILABLE",
      storageFailureCode: typeof error.code === "string" ? error.code : "UNEXPECTED_ERROR",
    });
  }
}

function sameContent(receipt, input, payloadHash) {
  return receipt.ownerUserId === input.userId && receipt.grantId === input.grantId
    && receipt.kind === input.kind && receipt.formatVersion === input.formatVersion
    && receipt.capturedAt.getTime() === new Date(input.capturedAt).getTime() && receipt.payloadHash === payloadHash;
}

export async function findOfflineActionReceipt(database, rawIdentity) {
  const { userId, deviceId, actionId } = offlineReceiptIdentitySchema.parse(rawIdentity);
  return database.offlineActionReceipt.findFirst({ where: { ownerUserId: userId, deviceId, actionId } });
}

// Internal persistence boundary, not an HTTP authorization/signature verifier.
// Ingestion must first bind real online identity/MFA and verify prepared entity
// scope/current permissions. Expiry alone never discards delayed observations.
export async function receiveOfflineAction(database, rawInput, { now = new Date() } = {}) {
  z.date().parse(now);
  const input = offlineCaptureEnvelopeSchema.parse(rawInput);
  const payload = validateOfflineCapturePayload(input.kind, input.payload);
  const payloadHash = hashOfflinePayload(payload);
  return receiptTransaction(database, async (tx) => {
    const existing = await tx.offlineActionReceipt.findUnique({ where: {
      deviceId_actionId: { deviceId: input.deviceId, actionId: input.actionId },
    } });
    if (existing) {
      if (!sameContent(existing, input, payloadHash)) fail("OFFLINE_ACTION_CONTENT_MISMATCH", "This action identity already contains different evidence.");
      return existing;
    }
    const grant = await tx.offlineAccessGrant.findUnique({ where: { id: input.grantId } });
    if (!grant || grant.ownerUserId !== input.userId || grant.deviceId !== input.deviceId
        || grant.formatVersion !== 1 || !grant.allowedActionKinds.includes(input.kind)) {
      fail("OFFLINE_ACTION_AUTHORITY_MISMATCH", "This action does not belong to the original device authority.", 403);
    }
    assertOfflineActionRole(grant.roleCode, input.kind);
    const capturedAt = new Date(input.capturedAt);
    if (!grant.activatedAt || capturedAt < grant.activatedAt || capturedAt >= grant.expiresAt || capturedAt > now) {
      fail("OFFLINE_ACTION_OUTSIDE_ACCESS_WINDOW", "The asserted capture time is outside its original access window.", 400);
    }
    if (payload.doctorId && payload.doctorId !== grant.doctorId) {
      fail("OFFLINE_ACTION_AUTHORITY_MISMATCH", "The captured doctor does not match the grant.", 403);
    }
    if (payload.historyActionId === input.actionId || payload.billActionId === input.actionId) {
      fail("OFFLINE_INVALID_DEPENDENCY", "An offline action cannot depend on itself.", 400);
    }
    const observations = input.kind === "queue.history" ? payload.events.map((event) => event.occurredAt)
      : input.kind === "cash.capture" ? [payload.collectedAt] : [];
    if (observations.some((value) => new Date(value) < grant.activatedAt || new Date(value) > capturedAt)) {
      fail("OFFLINE_INVALID_OBSERVATION_TIME", "The observation time is outside its capture window.", 400);
    }
    if (input.kind === "queue.history") {
      const claim = await tx.offlineQueueClaim.findUnique({ where: { id: payload.claimId } });
      if (!claim || claim.grantId !== grant.id || claim.deviceId !== input.deviceId
          || payload.clinicDate !== grant.clinicDate.toISOString().slice(0, 10)
          || capturedAt < claim.acquiredAt || capturedAt >= claim.expiresAt
          || (claim.releasedAt && capturedAt >= claim.releasedAt)
          || observations.some((value) => new Date(value) < claim.acquiredAt)) {
        fail("OFFLINE_ACTION_CLAIM_MISMATCH", "The history does not match its original queue claim.", 403);
      }
    }
    // ON CONFLICT waits for an in-flight equal identity. Staging and its receipt
    // either commit together or roll back together, including nested callers.
    const inserted = await tx.offlineActionReceipt.createMany({ data: [{
      id: randomUUID(), actionId: input.actionId, deviceId: input.deviceId, ownerUserId: input.userId,
      grantId: input.grantId, kind: input.kind, formatVersion: input.formatVersion,
      payloadHash, capturedAt, receivedAt: now, updatedAt: now,
    }], skipDuplicates: true });
    const receipt = await tx.offlineActionReceipt.findUniqueOrThrow({ where: {
      deviceId_actionId: { deviceId: input.deviceId, actionId: input.actionId },
    } });
    if (!sameContent(receipt, input, payloadHash)) fail("OFFLINE_ACTION_CONTENT_MISMATCH", "This action identity already contains different evidence.");
    if (inserted.count === 1) await stageOfflineCapture(tx, receipt, payload);
    return receipt;
  });
}

const transitionSchema = offlineReceiptIdentitySchema.extend({
  state: z.enum(offlineReceiptStates), reasonCode: offlineReasonCode.optional(),
  resolutionCode: offlineReasonCode.optional(), resolvedByReceiptId: z.uuid().optional(),
  actorUserId: z.uuid(), now: z.date().optional(),
}).strict().superRefine((input, ctx) => {
  if (["WAITING_DEPENDENCY", "NEEDS_REVIEW"].includes(input.state) !== Boolean(input.reasonCode)
      || (input.state === "RESOLVED") !== Boolean(input.resolutionCode)
      || (input.resolvedByReceiptId && input.state !== "RESOLVED")) {
    ctx.addIssue({ code: "custom", message: "The receipt state requires the matching structured reason or resolution." });
  }
});

const canonicalFields = (result) => ({
  canonicalPatientId: result.patientId ?? null, canonicalAppointmentId: result.appointmentId ?? null,
  canonicalQueueEntryId: result.queueEntryId ?? null, canonicalPaymentId: result.paymentId ?? null,
});

// The effect receives the SAME transaction as acknowledgement and audit. It is
// deliberately not run again when an applied/resolved receipt is retried.
export async function transitionOfflineActionReceipt(database, rawInput, effect) {
  const input = transitionSchema.parse(rawInput);
  return receiptTransaction(database, async (tx) => {
    const locked = await tx.$queryRaw`SELECT "id" FROM "OfflineActionReceipt"
      WHERE "deviceId" = ${input.deviceId}::uuid AND "actionId" = ${input.actionId}::uuid
        AND "ownerUserId" = ${input.userId}::uuid FOR UPDATE`;
    if (!locked.length) fail("OFFLINE_RECEIPT_NOT_FOUND", "The offline receipt is unavailable.", 404);
    const receipt = await tx.offlineActionReceipt.findUniqueOrThrow({ where: { id: locked[0].id } });
    assertOfflineReceiptTransition(receipt.state, input.state);
    if (terminalOfflineReceiptStates.includes(receipt.state)) {
      if (receipt.state === "RESOLVED" && (receipt.resolutionCode !== input.resolutionCode
          || receipt.resolvedByUserId !== input.actorUserId || receipt.resolvedByReceiptId !== (input.resolvedByReceiptId ?? null))) {
        fail("OFFLINE_RECEIPT_STATE_CONFLICT", "A terminal resolution cannot be changed.");
      }
      return receipt;
    }
    if (input.state === receipt.state && receipt.reasonCode === (input.reasonCode ?? null)) return receipt;
    if (input.state === "APPLIED" && typeof effect !== "function") {
      fail("OFFLINE_APPLICATION_TRANSACTION_REQUIRED", "An applied receipt requires a canonical effect in the same transaction.", 400);
    }
    if (effect && !["APPLIED", "RESOLVED"].includes(input.state)) {
      fail("OFFLINE_APPLICATION_TRANSACTION_REQUIRED", "Pending receipts cannot execute canonical effects.", 400);
    }
    if (input.resolvedByReceiptId) {
      const source = await tx.offlineActionReceipt.findUnique({ where: { id: input.resolvedByReceiptId } });
      if (!source || source.state !== "APPLIED" || source.id === receipt.id
          || source.ownerUserId !== receipt.ownerUserId || source.deviceId !== receipt.deviceId || source.kind !== receipt.kind) {
        fail("OFFLINE_RESOLUTION_LINK_MISMATCH", "The applied resolution source does not match this receipt.", 403);
      }
    }
    const now = input.now ?? new Date();
    if (now < receipt.receivedAt) fail("OFFLINE_INVALID_RECEIPT_TIME", "Server application time cannot precede receipt.", 400);
    const result = offlineCanonicalResultSchema.parse(effect ? await effect(tx, receipt) : {});
    const required = { "patient.registration": "patientId", "queue.history": "appointmentId",
      "diagnosis.draft": "appointmentId", "bill.draft": "paymentId", "cash.capture": "paymentId" }[receipt.kind];
    if (input.state === "APPLIED" && !result[required]) {
      fail("OFFLINE_CANONICAL_RESULT_REQUIRED", "The canonical action result is missing.", 400);
    }
    const updated = await tx.offlineActionReceipt.update({ where: { id: receipt.id }, data: {
      state: input.state, reasonCode: input.reasonCode ?? null, updatedAt: now,
      appliedAt: input.state === "APPLIED" ? now : null,
      resolvedAt: input.state === "RESOLVED" ? now : null,
      resolutionCode: input.resolutionCode ?? null,
      resolvedByUserId: input.state === "RESOLVED" ? input.actorUserId : null,
      resolvedByReceiptId: input.resolvedByReceiptId ?? null, ...canonicalFields(result),
    } });
    await tx.auditTrail.create({ data: {
      actorUserId: input.actorUserId, action: `OFFLINE_ACTION_${input.state}`, entityType: "OFFLINE_ACTION", entityId: receipt.id,
      oldValues: { state: receipt.state, reasonCode: receipt.reasonCode },
      newValues: { state: updated.state, reasonCode: updated.reasonCode, resolutionCode: updated.resolutionCode, ...canonicalFields(result) },
    } });
    return updated;
  });
}
