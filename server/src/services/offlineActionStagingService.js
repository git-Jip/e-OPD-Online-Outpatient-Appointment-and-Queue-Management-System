import { offlineCapturePayloadSchemas } from "../common/validators/offlineCaptureSchemas.js";
import { canonicalOfflinePayload } from "../security/offlineReceiptPolicy.js";

export function validateOfflineCapturePayload(kind, payload) {
  const preserved = JSON.parse(canonicalOfflinePayload(payload));
  offlineCapturePayloadSchemas[kind].parse(preserved);
  return preserved; // Preserve original text/values, not validator transformations.
}

export async function stageOfflineCapture(tx, receipt, payload) {
  const receiptId = receipt.id;
  switch (receipt.kind) {
    case "patient.registration":
      return tx.offlinePatientRegistrationDraft.create({ data: { receiptId, patient: payload.patient } });
    case "queue.history":
      return tx.offlineConsultationHistory.create({ data: {
        ...payload, receiptId, clinicDate: new Date(`${payload.clinicDate}T00:00:00Z`),
        baseAppointmentUpdatedAt: payload.baseAppointmentUpdatedAt ? new Date(payload.baseAppointmentUpdatedAt) : null,
        baseQueueUpdatedAt: payload.baseQueueUpdatedAt ? new Date(payload.baseQueueUpdatedAt) : null,
      } });
    case "diagnosis.draft":
      return tx.offlineDiagnosisDraft.create({ data: {
        ...payload, receiptId, baseAppointmentUpdatedAt: new Date(payload.baseAppointmentUpdatedAt),
      } });
    case "bill.draft":
      return tx.offlineBillDraft.create({ data: { ...payload, receiptId } });
    case "cash.capture":
      return tx.offlineCashCapture.create({ data: { ...payload, receiptId, collectedAt: new Date(payload.collectedAt) } });
  }
  throw new TypeError("Unsupported offline capture kind.");
}
