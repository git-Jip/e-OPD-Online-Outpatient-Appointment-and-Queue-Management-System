import { getBusinessDateText, getBusinessTimeText } from "../common/utils/date.js";
import { AppError } from "../common/utils/AppError.js";
import { applyOfflineCapture } from "./offlineCaptureApplicationService.js";
import { selectCheckedDiagnosisForHistory } from "./offlineDiagnosisService.js";
import { validateOfflineHistoryChain } from "./offlineHistoryValidation.js";
import { ensureConsultationCharge } from "./consultationBillingService.js";

const review = (reasonCode) => ({ state: "NEEDS_REVIEW", reasonCode });
const waiting = (reasonCode) => ({ state: "WAITING_DEPENDENCY", reasonCode });
const day = (date) => date.toISOString().slice(0, 10);
const at = (event) => event ? new Date(event.occurredAt) : null;
const eventAt = (events, type) => at(events.find((event) => event.type === type));
const identity = (receipt) => ({ userId: receipt.ownerUserId, deviceId: receipt.deviceId, actionId: receipt.actionId });

function nominalEnd(start) {
  const [hour, minute] = start.split(":").map(Number);
  const end = Math.min(hour * 60 + minute + 30, 23 * 60 + 59);
  return `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
}

async function clinicalIdentity(tx, history, grant, { allowSamePointer = false } = {}) {
  if (grant.roleCode !== "DOCTOR_SECRETARY" || grant.doctorId !== history.doctorId
      || grant.queueSessionId !== history.claim.queueSessionId || grant.id !== history.claim.grantId
      || grant.deviceId !== history.receipt.deviceId || grant.ownerUserId !== history.receipt.ownerUserId
      || day(grant.clinicDate) !== day(history.clinicDate)
      || !grant.scope?.patientIds?.includes(history.patientId)) return review("OFFLINE_HISTORY_AUTHORITY_CONFLICT");
  if (history.events.some((event) => getBusinessDateText(new Date(event.occurredAt)) !== day(history.clinicDate))) {
    return review("OFFLINE_HISTORY_EVENT_DAY_CONFLICT");
  }
  const session = await tx.queueSession.findUnique({ where: { id: history.claim.queueSessionId } });
  if (!session || session.doctorId !== history.doctorId || day(session.queueDate) !== day(history.clinicDate)) {
    return review("OFFLINE_HISTORY_CLINIC_CHANGED");
  }
  const patient = await tx.patient.findUnique({ where: { id: history.patientId },
    include: { user: { include: { role: true } } } });
  const archive = await tx.archive.findFirst({ where: { entityType: "PATIENT", entityId: history.patientId, restoredAt: null },
    select: { id: true } });
  if (!patient || patient.user.status !== "ACTIVE" || patient.user.deletedAt || patient.user.role.code !== "PATIENT"
      || !patient.user.role.isActive || archive) return review("OFFLINE_HISTORY_PATIENT_CHANGED");
  let appointment = null;
  let queue = null;
  if (history.appointmentId) {
    if (!grant.scope?.appointmentIds?.includes(history.appointmentId)
        || (history.queueEntryId && !grant.scope?.queueEntryIds?.includes(history.queueEntryId))
        || !history.baseAppointmentUpdatedAt) return review("OFFLINE_HISTORY_PREPARED_IDENTITY_CONFLICT");
    appointment = await tx.appointment.findUnique({ where: { id: history.appointmentId }, include: { queue: true } });
    if (!appointment || appointment.patientId !== history.patientId || appointment.doctorId !== history.doctorId
        || day(appointment.appointmentDate) !== day(history.clinicDate)
        || appointment.updatedAt.getTime() !== history.baseAppointmentUpdatedAt.getTime()
        || !["CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"].includes(appointment.status)) {
      return review("OFFLINE_HISTORY_APPOINTMENT_CHANGED");
    }
    queue = appointment.queue;
    if (history.queueEntryId !== (queue?.id ?? null)
        || (queue && (queue.patientId !== history.patientId || queue.queueSessionId !== session.id
          || queue.updatedAt.getTime() !== history.baseQueueUpdatedAt?.getTime()
          || !["WAITING", "CALLED", "SERVING", "SKIPPED"].includes(queue.status)))
        || (!queue && history.baseQueueUpdatedAt)) return review("OFFLINE_HISTORY_QUEUE_CHANGED");
    if (queue && session.currentlyServingNumber === queue.queueNumber && !allowSamePointer) {
      return review("OFFLINE_LIVE_SERVING_POINTER_CONFLICT");
    }
  } else {
    if (history.queueEntryId || history.baseAppointmentUpdatedAt || history.baseQueueUpdatedAt
        || !history.provisionalLabel) return review("OFFLINE_HISTORY_NEW_VISIT_IDENTITY_CONFLICT");
    const competing = await tx.appointment.findFirst({ where: { patientId: history.patientId,
      doctorId: history.doctorId, appointmentDate: history.clinicDate }, select: { id: true } });
    if (competing) return review("OFFLINE_HISTORY_VISIT_AMBIGUOUS");
    const activeQueue = await tx.queue.findFirst({ where: { queueSessionId: session.id, patientId: history.patientId,
      status: { in: ["WAITING", "CALLED", "SERVING", "SKIPPED"] } }, select: { id: true } });
    if (activeQueue) return review("OFFLINE_HISTORY_QUEUE_DUPLICATE");
    if (getBusinessTimeText(new Date(history.events[0].occurredAt)) === "23:59") {
      return review("OFFLINE_HISTORY_TIME_CONFLICT");
    }
  }
  return { state: "READY", session, appointment, queue };
}

async function applyClinicalHistory(tx, receipt, history, diagnosis, checked, { clearSamePointer = false } = {}) {
  // The queue-session lock serializes number allocation with normal live queue
  // writers; all current versions are read again after acquiring it.
  await tx.$queryRaw`SELECT "id" FROM "QueueSession" WHERE "id"=${checked.session.id}::uuid FOR UPDATE`;
  const fresh = await clinicalIdentity(tx, history, await tx.offlineAccessGrant.findUniqueOrThrow({ where: { id: receipt.grantId } }),
    { allowSamePointer: clearSamePointer });
  if (fresh.state !== "READY") {
    throw new AppError("The canonical visit changed during application.", 409, { code: fresh.reasonCode });
  }
  if (clearSamePointer && (!fresh.queue || fresh.queue.status !== "SERVING"
      || fresh.session.currentlyServingNumber !== fresh.queue.queueNumber)) {
    throw new AppError("The live serving patient changed during handoff.", 409, { code: "OFFLINE_LIVE_SERVING_POINTER_CONFLICT" });
  }
  const finishedAt = at(history.events.at(-1));
  let appointment = fresh.appointment;
  if (!appointment) {
    const firstAt = at(history.events[0]);
    const startTime = getBusinessTimeText(firstAt);
    appointment = await tx.appointment.create({ data: {
      patientId: history.patientId, doctorId: history.doctorId, appointmentDate: history.clinicDate,
      startTime, endTime: nominalEnd(startTime), source: "WALK_IN", bookingPath: "SCHEDULE",
      status: "COMPLETED", bookedById: receipt.ownerUserId, checkedInAt: firstAt,
      diagnosis: diagnosis.diagnosis.trim(), completedAt: finishedAt,
    } });
  } else {
    appointment = await tx.appointment.update({ where: { id: appointment.id }, data: {
      status: "COMPLETED", diagnosis: diagnosis.diagnosis.trim(), completedAt: finishedAt,
    } });
  }
  let queue = fresh.queue;
  if (queue) {
    queue = await tx.queue.update({ where: { id: queue.id }, data: {
      status: "COMPLETED", completedAt: finishedAt,
      calledAt: eventAt(history.events, "CALLED") ?? queue.calledAt,
      serviceStartedAt: eventAt(history.events, "SERVING") ?? queue.serviceStartedAt,
    } });
  } else {
    const session = await tx.queueSession.update({ where: { id: fresh.session.id }, data: {
      lastIssuedNumber: { increment: 1 },
    } });
    queue = await tx.queue.create({ data: {
      queueSessionId: session.id, appointmentId: appointment.id, patientId: history.patientId,
      queueNumber: session.lastIssuedNumber, status: "COMPLETED", createdById: receipt.ownerUserId,
      checkedInAt: at(history.events[0]), calledAt: eventAt(history.events, "CALLED"),
      serviceStartedAt: eventAt(history.events, "SERVING"), completedAt: finishedAt,
    } });
  }
  const capturedBill = await tx.offlineBillDraft.findFirst({ where: { historyActionId: receipt.actionId },
    select: { receiptId: true } });
  if (!capturedBill) {
    const automaticBase = await ensureConsultationCharge(tx, receipt.ownerUserId, appointment.id);
    if (automaticBase) await tx.auditTrail.create({ data: { actorUserId: receipt.ownerUserId,
      action: "OFFLINE_AUTOMATIC_BASE_BILL_CREATED", entityType: "PAYMENT", entityId: automaticBase.id,
      newValues: { historyReceiptId: receipt.id, appointmentId: appointment.id } } });
  }
  if (diagnosis.sourceReceiptId) {
    const author = await tx.offlineActionReceipt.findUniqueOrThrow({ where: { id: diagnosis.sourceReceiptId } });
    await applyOfflineCapture(tx, identity(author), async () => ({ appointmentId: appointment.id }), { now: new Date() });
  }
  if (clearSamePointer) await tx.queueSession.update({ where: { id: fresh.session.id }, data: { currentlyServingNumber: null } });
  await tx.auditTrail.create({ data: {
    actorUserId: receipt.ownerUserId, action: "OFFLINE_CLINICAL_HISTORY_FINALIZED",
    entityType: "APPOINTMENT", entityId: appointment.id,
    newValues: { historyReceiptId: receipt.id, localConsultationId: history.localConsultationId,
      doctorAuthorUserId: diagnosis.authorUserId, diagnosisSourceReceiptId: diagnosis.sourceReceiptId ?? null,
      diagnosisSourceNoteId: diagnosis.sourceNoteId ?? null, queueEntryId: queue.id,
      provisionalLabel: history.provisionalLabel, assertedFinishedAt: finishedAt.toISOString() },
  } });
  return { patientId: history.patientId, appointmentId: appointment.id, queueEntryId: queue.id };
}

export async function evaluateOfflineClinicalHistory(tx, receipt, payload, { allowSamePointer = false } = {}) {
  const history = await tx.offlineConsultationHistory.findUniqueOrThrow({ where: { receiptId: receipt.id },
    include: { receipt: true, claim: true } });
  const rows = await tx.offlineConsultationHistory.findMany({ where: { localConsultationId: payload.localConsultationId },
    orderBy: [{ revision: "asc" }, { receiptId: "asc" }], take: 129, include: { receipt: true } });
  if (rows.length > 128) return review("OFFLINE_HISTORY_REVISION_LIMIT");
  const latest = rows.at(-1);
  if (rows.some((row) => row.revision === history.revision && row.receiptId !== receipt.id)) {
    return review("OFFLINE_HISTORY_REVISION_CONFLICT");
  }
  if (latest.receiptId !== receipt.id) {
    if (latest.receipt.state === "APPLIED") return { state: "RESOLVED", resolutionCode: "SUPERSEDED_BY_APPLIED_HISTORY",
      resolvedByReceiptId: latest.receiptId, canonical: { patientId: latest.patientId,
        appointmentId: latest.receipt.canonicalAppointmentId, queueEntryId: latest.receipt.canonicalQueueEntryId } };
    return waiting("OFFLINE_HISTORY_NEWER_REVISION_PENDING");
  }
  if (history.events.at(-1)?.type !== "FINISHED") return waiting("OFFLINE_LOCAL_FINISH_REQUIRED");
  const grant = await tx.offlineAccessGrant.findUniqueOrThrow({ where: { id: receipt.grantId } });
  const checked = await clinicalIdentity(tx, history, grant, { allowSamePointer });
  if (checked.state !== "READY") return checked;
  const chain = validateOfflineHistoryChain(rows, history, checked.queue?.status ?? "NEW");
  if (chain.state !== "READY") return chain;
  const diagnosis = await selectCheckedDiagnosisForHistory(tx, history, { allowSamePointerReview: allowSamePointer });
  if (diagnosis.state !== "READY") return diagnosis;
  if (!diagnosis.diagnosis.trim()) return review("OFFLINE_DIAGNOSIS_EMPTY");
  return { state: "APPLIED", supersededReceipts: rows.slice(0, -1).map((row) => row.receipt),
    effect: (transaction) => applyClinicalHistory(transaction, receipt, history, diagnosis, checked,
      { clearSamePointer: allowSamePointer }) };
}
