import { z } from "zod";
import { AppError } from "../common/utils/AppError.js";
import { offlineSignedCaptureSchema } from "../common/validators/offlineCaptureSchemas.js";
import { authorizeOfflinePersonnel, offlineFailure } from "./offlinePersonnelService.js";
import { verifyOfflineCaptureAuthority } from "../security/offlineCaptureAuthority.js";
import { validateOfflineCapturePayload } from "./offlineActionStagingService.js";
import { findOfflineActionReceipt, receiveOfflineAction, transitionOfflineActionReceipt } from "./offlineActionReceiptService.js";
import { enqueueOfflineApplication, reevaluateOfflineCaptures, wakeRelatedOfflineCaptures } from "./offlineReevaluationService.js";

export function offlineReceiptProjection(receipt) {
  return { receiptId: receipt.id, actionId: receipt.actionId, deviceId: receipt.deviceId, grantId: receipt.grantId,
    payloadHash: receipt.payloadHash, state: receipt.state, reasonCode: receipt.reasonCode, resolutionCode: receipt.resolutionCode,
    capturedAt: receipt.capturedAt.toISOString(), receivedAt: receipt.receivedAt.toISOString(),
    appliedAt: receipt.appliedAt?.toISOString() ?? null, resolvedAt: receipt.resolvedAt?.toISOString() ?? null,
    canonicalApplied: receipt.state === "APPLIED", terminal: ["APPLIED", "RESOLVED"].includes(receipt.state),
    canonical: { patientId: receipt.canonicalPatientId, appointmentId: receipt.canonicalAppointmentId,
      queueEntryId: receipt.canonicalQueueEntryId, paymentId: receipt.canonicalPaymentId } };
}

export function createOfflineCaptureService({ database, keys, adapters = {}, clock = () => new Date() }) {
  return {
    async receive(auth, body) {
      const { grant: signedGrant, signature, ...action } = offlineSignedCaptureSchema.parse(body);
      // Validate limits and kind-specific fields before any database side effect.
      validateOfflineCapturePayload(action.kind, action.payload);
      let receipt;
      try {
        receipt = await database.$transaction(async (tx) => {
          const now = clock();
          const context = await authorizeOfflinePersonnel(tx, auth, now);
          await verifyOfflineCaptureAuthority(tx, context, action, signedGrant, signature, keys, now);
          const saved = await receiveOfflineAction(tx, { userId: auth.userId, ...action }, { now });
          await enqueueOfflineApplication(tx, saved.id, saved, now);
          return saved;
        }, { timeout: 15000 });
        if (["APPLIED", "RESOLVED"].includes(receipt.state)) return { ...offlineReceiptProjection(receipt), remainingWork: false, retryAfterMs: 0 };
        // Commit evidence before dependency discovery. A crash or a large
        // fanout can delay/review processing, but cannot discard a cash capture.
        if (receipt.state !== "NEEDS_REVIEW") {
          try {
            await database.$transaction(async (tx) => {
              const work = await tx.$queryRaw`SELECT "relatedQueuedAt" FROM "OfflineApplicationWork"
                WHERE "rootReceiptId"=${receipt.id}::uuid AND "receiptId"=${receipt.id}::uuid FOR UPDATE`;
              if (work[0]?.relatedQueuedAt) return;
              await wakeRelatedOfflineCaptures(tx, receipt.id, receipt, action.payload, clock());
              await tx.offlineApplicationWork.update({ where: { rootReceiptId_receiptId: { rootReceiptId: receipt.id, receiptId: receipt.id } },
                data: { relatedQueuedAt: clock(), updatedAt: clock() } });
            }, { timeout: 15000 });
          } catch (error) {
            if (!(error instanceof AppError) || error.details?.code !== "OFFLINE_DEPENDENCY_SET_TOO_LARGE") throw error;
            await transitionOfflineActionReceipt(database, { userId: auth.userId, deviceId: action.deviceId, actionId: action.actionId,
              actorUserId: auth.userId, state: "NEEDS_REVIEW", reasonCode: error.details.code, now: clock() });
          }
        }
        const progress = await reevaluateOfflineCaptures(database, receipt.id, { adapters, now: clock });
        const current = await findOfflineActionReceipt(database, { userId: auth.userId, deviceId: action.deviceId, actionId: action.actionId });
        return { ...offlineReceiptProjection(current), ...progress };
      } catch (error) {
        if (error instanceof AppError || error instanceof z.ZodError) throw error;
        // Prisma invocation errors can contain full patient/diagnosis/cash
        // arguments. No raw storage error reaches the ordinary HTTP logger.
        throw new AppError("Offline evidence could not be processed. Keep the original capture and retry.", 503,
          { code: "OFFLINE_CAPTURE_STORAGE_UNAVAILABLE" });
      }
    },
    async status(auth, { deviceId, actionId }) {
      z.object({ deviceId: z.uuid(), actionId: z.uuid() }).strict().parse({ deviceId, actionId });
      return database.$transaction(async (tx) => {
        const context = await authorizeOfflinePersonnel(tx, auth, clock());
        const receipt = await findOfflineActionReceipt(tx, { userId: auth.userId, deviceId, actionId });
        if (!receipt) offlineFailure("OFFLINE_RECEIPT_NOT_FOUND", "This offline receipt is unavailable.", 404);
        const grant = await tx.offlineAccessGrant.findUniqueOrThrow({ where: { id: receipt.grantId } });
        if (grant.roleCode !== context.role || grant.doctorId !== context.doctorId) offlineFailure("OFFLINE_RECEIPT_ACCESS_CHANGED", "Your current clinic assignment cannot read this receipt.");
        return offlineReceiptProjection(receipt);
      });
    },
  };
}
