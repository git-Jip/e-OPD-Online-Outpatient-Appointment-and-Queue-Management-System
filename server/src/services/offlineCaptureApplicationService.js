import { transitionOfflineActionReceipt } from "./offlineActionReceiptService.js";
import { assertOfflinePreparedScope, revalidateOfflineApplicationAuthority } from "../security/offlineCaptureAuthority.js";

export async function readOfflineStagedPayload(tx, receipt) {
  const model = { "patient.registration": "offlinePatientRegistrationDraft", "queue.history": "offlineConsultationHistory",
    "diagnosis.draft": "offlineDiagnosisDraft", "bill.draft": "offlineBillDraft", "cash.capture": "offlineCashCapture" }[receipt.kind];
  const { receiptId: _receiptId, ...payload } = await tx[model].findUniqueOrThrow({ where: { receiptId: receipt.id } });
  for (const [field, value] of Object.entries(payload)) {
    if (value instanceof Date) payload[field] = field === "clinicDate" ? value.toISOString().slice(0, 10) : value.toISOString();
  }
  return payload;
}

// Domain adapters perform their clinical/financial checks inside this same
// transaction. Never call live HTTP routes or a gateway from this callback.
export function applyOfflineCapture(database, identity, effect, { now = new Date() } = {}) {
  return transitionOfflineActionReceipt(database, { ...identity, actorUserId: identity.userId, state: "APPLIED", now }, async (tx, receipt) => {
    const grant = await revalidateOfflineApplicationAuthority(tx, receipt);
    const payload = await readOfflineStagedPayload(tx, receipt);
    assertOfflinePreparedScope(grant, receipt.kind, payload);
    return effect(tx, receipt, payload, grant);
  });
}
