import { hash } from "../../lan/security/envelopes.js";
import { assertLocalQueueTransition } from "../../../../shared/localQueuePolicy.js";
import { clinicalConflict, writeRow } from "./domainWrites.js";

export async function applyDiagnosisOrCompletion(tx, x) {
  const { c, r, entry, visit, item, at, session } = x;
  const prior = x.earlier.filter(i => i.row.work.state === "APPLIED");
  const diagnoses = prior.filter(i => i.operation.kind === "LOCAL_DIAGNOSIS_SAVED" && i.operation.payload.command.visitId === visit.id);
  const entryVersion = prior.filter(i => i.operation.payload.command.entryId === entry.id &&
    ["QUEUE_STATUS", "PRIORITY_REQUEST", "PRIORITY_REVIEW", "COMPLETE_VISIT"].includes(i.operation.payload.command.action)).length;
  if (entry.status !== "SERVING" || visit.status !== "IN_CONSULTATION" || !session || session.status === "CLOSED" ||
      c.expectedEntryVersion !== String(entryVersion) || c.expectedDiagnosisVersion !== String(diagnoses.length)) throw clinicalConflict("CLINICAL_VERSION_CONFLICT");
  if (c.action === "SAVE_DIAGNOSIS") {
    if (r.visitId !== visit.id || r.diagnosisVersion !== String(diagnoses.length + 1) || r.diagnosisRevisionId !== item.row.operationId) throw clinicalConflict("DIAGNOSIS_PROVENANCE_CONFLICT");
    return writeRow(tx, item, "Appointment", visit.id, { diagnosis: c.diagnosis, updatedAt: at });
  }
  const revisionId = diagnoses.at(-1)?.row.operationId ?? null;
  if (!visit.diagnosis?.trim() || r.visitId !== visit.id || r.entryId !== entry.id || r.status !== "COMPLETED" || r.billingEligible !== true ||
      r.diagnosisVersion !== String(diagnoses.length) || r.diagnosisRevisionId !== revisionId || r.diagnosisHash !== hash(visit.diagnosis) ||
      r.preparedDiagnosisCheckpoint !== (revisionId ? null : String(x.scope.checkpoint))) throw clinicalConflict("COMPLETION_DIAGNOSIS_CONFLICT");
  assertLocalQueueTransition({ from: entry.status, to: "COMPLETED", sessionStatus: session.status, diagnosisCommitted: true });
  await writeRow(tx, item, "Appointment", visit.id, { status: "COMPLETED", completedAt: at, updatedAt: at });
  await writeRow(tx, item, "QueueEntry", entry.id, { status: "COMPLETED", completedAt: at, updatedAt: at });
  await writeRow(tx, item, "QueueSession", session.id, { currentlyServingNumber: null, updatedAt: at });
}
