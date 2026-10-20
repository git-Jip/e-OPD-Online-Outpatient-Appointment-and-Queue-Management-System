// Comparison only. The owner-confirmed handoff rechecks every version inside
// its own serializable transaction before changing a live queue or pointer.
import { revalidateOfflineApplicationAuthority } from "../security/offlineCaptureAuthority.js";

export async function compareOfflineLiveResume(tx, historyReceiptId, actorUserId) {
  const history = await tx.offlineConsultationHistory.findUnique({ where: { receiptId: historyReceiptId },
    include: { receipt: { include: { grant: true } }, claim: true } });
  if (!history || history.receipt.kind !== "queue.history" || history.events.at(-1)?.type === "FINISHED") {
    return { state: "UNAVAILABLE", reasonCode: "OFFLINE_ACTIVE_HISTORY_REQUIRED" };
  }
  if (history.receipt.ownerUserId !== actorUserId || history.receipt.grant.roleCode !== "DOCTOR_SECRETARY"
      || history.receipt.grant.doctorId !== history.doctorId
      || history.receipt.grantId !== history.claim.grantId
      || !["RECEIVED", "WAITING_DEPENDENCY"].includes(history.receipt.state)) {
    return { state: "UNAVAILABLE", reasonCode: "OFFLINE_LIVE_AUTHORITY_REQUIRED" };
  }
  await revalidateOfflineApplicationAuthority(tx, history.receipt);
  const session = await tx.queueSession.findUnique({ where: { id: history.claim.queueSessionId } });
  const appointment = history.appointmentId
    ? await tx.appointment.findUnique({ where: { id: history.appointmentId } }) : null;
  const queue = history.queueEntryId ? await tx.queue.findUnique({ where: { id: history.queueEntryId } }) : null;
  const conflict = !session || session.status === "CLOSED" || session.doctorId !== history.doctorId
    || session.queueDate.getTime() !== history.clinicDate.getTime()
    || Boolean(history.appointmentId) !== Boolean(appointment)
    || Boolean(history.queueEntryId) !== Boolean(queue)
    || (appointment && (appointment.patientId !== history.patientId || appointment.doctorId !== history.doctorId
      || appointment.appointmentDate.getTime() !== history.clinicDate.getTime()
      || appointment.updatedAt.getTime() !== history.baseAppointmentUpdatedAt?.getTime()))
    || (queue && (queue.patientId !== history.patientId || queue.queueSessionId !== session.id
      || queue.appointmentId !== history.appointmentId || queue.updatedAt.getTime() !== history.baseQueueUpdatedAt?.getTime()));
  if (conflict || (queue && !["WAITING", "CALLED", "SERVING", "SKIPPED"].includes(queue.status))
      || (appointment && !["CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"].includes(appointment.status))) {
    return { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_LIVE_BASE_CHANGED" };
  }
  return { state: "PROPOSAL", historyReceiptId, doctorId: history.doctorId,
    patientId: history.patientId, appointmentId: history.appointmentId, queueEntryId: history.queueEntryId,
    localStatus: history.events.at(-1).type, canonicalStatus: queue?.status ?? null,
    officialQueueNumber: queue?.queueNumber ?? null,
    clinicDate: history.clinicDate.toISOString().slice(0, 10),
    version: { sessionUpdatedAt: session.updatedAt.toISOString(),
      appointmentUpdatedAt: appointment?.updatedAt.toISOString() ?? null,
      queueUpdatedAt: queue?.updatedAt.toISOString() ?? null,
      currentlyServingNumber: session.currentlyServingNumber, lastIssuedNumber: session.lastIssuedNumber } };
}
