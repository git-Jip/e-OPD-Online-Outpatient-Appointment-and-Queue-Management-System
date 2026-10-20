import { applyOfflineCapture, readOfflineStagedPayload } from "./offlineCaptureApplicationService.js";
import { transitionOfflineActionReceipt } from "./offlineActionReceiptService.js";
import { revalidateOfflineApplicationAuthority } from "../security/offlineCaptureAuthority.js";
import { AppError } from "../common/utils/AppError.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";

const terminal = (r) => ["APPLIED", "RESOLVED", "NEEDS_REVIEW"].includes(r.state);
const receiptIdentity = (r) => ({ userId: r.ownerUserId, deviceId: r.deviceId, actionId: r.actionId });

export async function enqueueOfflineApplication(tx, rootReceiptId, receipt, now) {
  if (terminal(receipt)) return;
  await tx.offlineApplicationWork.upsert({ where: { rootReceiptId_receiptId: { rootReceiptId, receiptId: receipt.id } },
    create: { rootReceiptId, receiptId: receipt.id, createdAt: now, updatedAt: now },
    update: { wakeVersion: { increment: 1 }, updatedAt: now } });
}

export async function wakeRelatedOfflineCaptures(tx, rootReceiptId, source, payload, now) {
  const grant = await tx.offlineAccessGrant.findUniqueOrThrow({ where: { id: source.grantId } });
  const appointmentId = payload.appointmentId ?? source.canonicalAppointmentId;
  const sameDevice = { ownerUserId: source.ownerUserId, deviceId: source.deviceId };
  const related = [{ id: source.id }, { ...sameDevice, billDraft: { historyActionId: source.actionId } },
    { ...sameDevice, cashCapture: { billActionId: source.actionId } }];
  for (const actionId of [payload.historyActionId, payload.billActionId].filter(Boolean)) related.push({ ...sameDevice, actionId });
  if (payload.localConsultationId) related.push({ ...sameDevice, consultationHistory: { localConsultationId: payload.localConsultationId } });
  if (appointmentId && grant.doctorId) related.push({ grant: { doctorId: grant.doctorId }, OR: [
    { consultationHistory: { appointmentId } }, { diagnosisDraft: { appointmentId } }, { billDraft: { appointmentId } },
    { canonicalAppointmentId: appointmentId },
  ] });
  // The prepared roster is bounded; refuse a fanout beyond this budget rather
  // than omit dependants. Each remaining application has a durable work cursor.
  const receipts = await tx.offlineActionReceipt.findMany({ where: { state: { in: ["RECEIVED", "WAITING_DEPENDENCY"] }, OR: related }, take: 1001, orderBy: { id: "asc" } });
  if (receipts.length > 1000) throw new AppError("This offline dependency set requires review.", 409, { code: "OFFLINE_DEPENDENCY_SET_TOO_LARGE" });
  for (const receipt of receipts) await enqueueOfflineApplication(tx, rootReceiptId, receipt, now);
}

export async function reevaluateOfflineCaptures(database, rootReceiptId, { adapters = {}, now = () => new Date(), limit = 16 } = {}) {
  for (let index = 0; index < Math.min(limit, 32); index++) {
    const processed = await runSerializableTransaction(database, async (tx) => {
      const rows = await tx.$queryRaw`SELECT "receiptId", "wakeVersion" FROM "OfflineApplicationWork"
        WHERE "rootReceiptId" = ${rootReceiptId}::uuid AND "processedVersion" < "wakeVersion"
        ORDER BY "createdAt", "receiptId" FOR UPDATE SKIP LOCKED LIMIT 1`;
      if (!rows.length) return false;
      const work = rows[0];
      const receipt = await tx.offlineActionReceipt.findUniqueOrThrow({ where: { id: work.receiptId } });
      const at = now();
      if (!terminal(receipt)) {
        let updated;
        let payload;
        try {
          await revalidateOfflineApplicationAuthority(tx, receipt);
          payload = await readOfflineStagedPayload(tx, receipt);
          const decision = adapters[receipt.kind] ? await adapters[receipt.kind](tx, receipt, payload, at)
            : { state: "WAITING_DEPENDENCY", reasonCode: "OFFLINE_APPLICATION_NOT_ENABLED" };
          if (decision.state === "APPLIED") {
            updated = await applyOfflineCapture(tx, receiptIdentity(receipt), decision.effect, { now: at });
            for (const predecessor of decision.supersededReceipts ?? []) {
              await transitionOfflineActionReceipt(tx, { ...receiptIdentity(predecessor), actorUserId: predecessor.ownerUserId,
                state: "RESOLVED", resolutionCode: "SUPERSEDED_BY_APPLIED_HISTORY",
                resolvedByReceiptId: updated.id, now: at }, async () => ({
                patientId: updated.canonicalPatientId, appointmentId: updated.canonicalAppointmentId,
                queueEntryId: updated.canonicalQueueEntryId,
              }));
            }
          } else if (decision.state === "RESOLVED") {
            updated = await transitionOfflineActionReceipt(tx, { ...receiptIdentity(receipt), actorUserId: receipt.ownerUserId,
              state: "RESOLVED", resolutionCode: decision.resolutionCode,
              resolvedByReceiptId: decision.resolvedByReceiptId, now: at }, async () => decision.canonical);
          } else updated = await transitionOfflineActionReceipt(tx, { ...receiptIdentity(receipt), actorUserId: receipt.ownerUserId,
            state: decision.state, reasonCode: decision.reasonCode, now: at });
        } catch (error) {
          if (!(error instanceof AppError) || ![403, 409].includes(error.statusCode)) throw error;
          updated = await transitionOfflineActionReceipt(tx, { ...receiptIdentity(receipt), actorUserId: receipt.ownerUserId,
            state: "NEEDS_REVIEW", reasonCode: error.details?.code ?? "OFFLINE_APPLICATION_REVIEW_REQUIRED", now: at });
        }
        if (["APPLIED", "NEEDS_REVIEW", "RESOLVED"].includes(updated.state)) {
          await wakeRelatedOfflineCaptures(tx, rootReceiptId, updated, payload ?? {}, at);
        }
      }
      await tx.offlineApplicationWork.update({ where: { rootReceiptId_receiptId: { rootReceiptId, receiptId: receipt.id } },
        data: { processedVersion: work.wakeVersion, lastAttemptAt: at, updatedAt: at } });
      return true;
    }, { retryCodes: ["P2034", "P2002"], retryDelayMs: 10, transactionOptions: { timeout: 10000 } });
    if (!processed) break;
  }
  const remaining = await database.offlineApplicationWork.findFirst({ where: { rootReceiptId,
    processedVersion: { lt: database.offlineApplicationWork.fields.wakeVersion } }, select: { receiptId: true } });
  return { remainingWork: Boolean(remaining), retryAfterMs: remaining ? 1000 : 5000 };
}
