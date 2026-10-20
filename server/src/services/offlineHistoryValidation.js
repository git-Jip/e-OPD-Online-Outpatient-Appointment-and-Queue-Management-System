import { hashOfflinePayload } from "../security/offlineReceiptPolicy.js";

const transitions = {
  NEW: ["REGISTERED"],
  WAITING: ["CALLED", "SKIPPED"], CALLED: ["SERVING", "SKIPPED"],
  SKIPPED: ["CALLED"], SERVING: ["FINISHED"], FINISHED: [],
};

const sameEvent = (left, right) => left.sequence === right.sequence
  && left.type === right.type && left.occurredAt === right.occurredAt;

export function validateOfflineHistoryChain(rows, latest, initialStatus) {
  if (rows.length > 128 || rows.length > latest.revision
      || rows.some((row, index) => index && row.revision === rows[index - 1].revision)) {
    return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_HISTORY_REVISION_CONFLICT" };
  }
  if (rows.length < latest.revision) return { state: "WAITING_DEPENDENCY", reasonCode: "OFFLINE_HISTORY_PREDECESSOR_REQUIRED" };
  let status = initialStatus;
  let previous = null;
  for (const row of rows) {
    if (row.revision !== (previous?.revision ?? 0) + 1 || row.baseRevision !== (previous?.revision ?? 0)) {
      return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_HISTORY_REVISION_CONFLICT" };
    }
    if (row.localConsultationId !== latest.localConsultationId || row.claimId !== latest.claimId
        || row.doctorId !== latest.doctorId || row.patientId !== latest.patientId
        || row.appointmentId !== latest.appointmentId || row.queueEntryId !== latest.queueEntryId
        || row.clinicDate.getTime() !== latest.clinicDate.getTime()
        || row.baseAppointmentUpdatedAt?.getTime() !== latest.baseAppointmentUpdatedAt?.getTime()
        || row.baseQueueUpdatedAt?.getTime() !== latest.baseQueueUpdatedAt?.getTime()
        || row.provisionalLabel !== latest.provisionalLabel
        || row.receipt.ownerUserId !== latest.receipt.ownerUserId
        || row.receipt.deviceId !== latest.receipt.deviceId
        || row.receipt.grantId !== latest.receipt.grantId) {
      return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_HISTORY_IDENTITY_CONFLICT" };
    }
    if (previous && (row.baseHistoryHash !== previous.receipt.payloadHash
        || row.events.length !== previous.events.length + 1
        || row.receipt.capturedAt < previous.receipt.capturedAt
        || new Date(row.events.at(-1).occurredAt) < previous.receipt.capturedAt
        || !previous.events.every((event, index) => sameEvent(event, row.events[index])))) {
      return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_HISTORY_PREFIX_CONFLICT" };
    }
    if (!previous && (row.baseHistoryHash !== null || row.events.length !== 1)) {
      return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_HISTORY_INITIAL_CONFLICT" };
    }
    const event = row.events.at(-1);
    if (event.sequence !== row.events.length || !transitions[status]?.includes(event.type)
        || (previous && event.occurredAt < previous.events.at(-1).occurredAt)
        || hashOfflinePayload({ localConsultationId: row.localConsultationId, revision: row.revision,
          baseRevision: row.baseRevision, baseHistoryHash: row.baseHistoryHash, claimId: row.claimId,
          doctorId: row.doctorId, clinicDate: row.clinicDate.toISOString().slice(0, 10),
          patientId: row.patientId, appointmentId: row.appointmentId, queueEntryId: row.queueEntryId,
          baseAppointmentUpdatedAt: row.baseAppointmentUpdatedAt?.toISOString() ?? null,
          baseQueueUpdatedAt: row.baseQueueUpdatedAt?.toISOString() ?? null,
          provisionalLabel: row.provisionalLabel, events: row.events }) !== row.receipt.payloadHash) {
      return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_HISTORY_EVENT_CONFLICT" };
    }
    status = event.type === "REGISTERED" ? "WAITING" : event.type;
    previous = row;
  }
  return { state: "READY", status };
}
