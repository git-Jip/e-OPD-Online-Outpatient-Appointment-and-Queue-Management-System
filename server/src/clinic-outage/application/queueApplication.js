import { canonical } from "../../lan/security/envelopes.js";
import { assertLocalArrival, assertLocalQueueTransition, assertLocalPriority } from "../../../../shared/localQueuePolicy.js";
import { assertPreparedSchedule } from "../../lan/queue/commands.js";
import { clinicalConflict, unchanged, writeRow } from "./domainWrites.js";
import { clinicalSelect } from "./clinicalContext.js";

export async function ensureSession(tx, x, initial = {}) {
  if (x.session) return x.session;
  return writeRow(tx, x.item, "QueueSession", x.sessionId, { doctorId: x.scope.doctorId, queueDate: x.scope.clinicDate,
    status: "OPEN", lastIssuedNumber: 0, currentlyServingNumber: null, openedById: x.p.userId, closedById: null,
    openedAt: x.at, closedAt: null, createdAt: x.at, updatedAt: x.at, ...initial }, true);
}
export async function applyArrival(tx, x) {
  const { c, r, data, scope, at, item } = x;
  const session = x.session ?? { id: x.sessionId, status: "OPEN", lastIssuedNumber: 0 };
  if (session.status !== "OPEN" || r.status !== "WAITING" || !Number.isInteger(r.queueNumber) || r.queueNumber !== session.lastIssuedNumber + 1 ||
    !r.entryId || !r.visitId || x.entry || await tx.queue.count({ where: { queueSessionId: session.id, patientId: x.patientId, status: { in: ["WAITING", "CALLED", "SERVING"] } } })) throw clinicalConflict("QUEUE_NUMBER_OR_ARRIVAL_CONFLICT");
  if (c.action === "WALK_IN") {
    assertPreparedSchedule(data, c, scope);
    const expected = data.schedules.find(s => s.id === c.scheduleId), current = await tx.doctorSchedule.findUnique({ where: { id: c.scheduleId }, select: clinicalSelect.schedule });
    if (canonical(JSON.parse(JSON.stringify(current))) !== canonical(expected) || c.reasonForVisit.length > 500) throw clinicalConflict("PREPARED_SCHEDULE_OR_CONCERN_CONFLICT");
    if (x.visit || await tx.appointment.count({ where: { doctorId: scope.doctorId, appointmentDate: scope.clinicDate, patientId: c.patientId,
      status: { notIn: ["CANCELLED", "NO_SHOW", "REJECTED", "EXPIRED"] } } })) throw clinicalConflict("DUPLICATE_EXISTING_PATIENT_VISIT");
    await writeRow(tx, item, "Appointment", r.visitId, { patientId: c.patientId, doctorId: scope.doctorId, scheduleId: c.scheduleId,
      appointmentDate: scope.clinicDate, startTime: c.startTime, endTime: c.endTime, reasonForVisit: c.reasonForVisit, diagnosis: null,
      source: "WALK_IN", bookingPath: "SCHEDULE", status: "IN_QUEUE", bookedById: x.p.userId, reviewedById: null, cancelledById: null,
      cancellationReason: null, rejectionReason: null, cancelledAt: null, reviewedAt: null, confirmedAt: null,
      checkedInAt: at, completedAt: null, createdAt: at, updatedAt: at }, true);
  } else {
    if (r.visitId !== c.appointmentId || !data.appointments.some(a => a.id === c.appointmentId)) throw clinicalConflict("PREPARED_APPOINTMENT_REQUIRED");
    assertLocalArrival(x.visit, at);
    if (await tx.queue.count({ where: { appointmentId: x.visitId } })) throw clinicalConflict("APPOINTMENT_ALREADY_QUEUED");
    await writeRow(tx, item, "Appointment", x.visitId, { status: "IN_QUEUE", checkedInAt: x.visit.checkedInAt ?? at, updatedAt: at });
  }
  if (!x.session) await ensureSession(tx, x, { lastIssuedNumber: r.queueNumber });
  await writeRow(tx, item, "QueueEntry", r.entryId, { queueSessionId: session.id, appointmentId: r.visitId, patientId: x.patientId,
    queueNumber: r.queueNumber, status: "WAITING", createdById: x.p.userId, checkedInAt: x.visit?.checkedInAt ?? at,
    calledAt: null, serviceStartedAt: null, completedAt: null, skippedAt: null, createdAt: at, updatedAt: at }, true);
  const priority = data.priorities.find(p => p.appointmentId === r.visitId && !p.queueEntryId);
  if (priority) { await unchanged(tx, scope, "PriorityRequest", priority.id, priority); await writeRow(tx, item, "PriorityRequest", priority.id, { queueEntryId: r.entryId }); }
  if (x.session) await writeRow(tx, item, "QueueSession", session.id, { lastIssuedNumber: r.queueNumber, updatedAt: at });
}
export async function applyQueueState(tx, x) {
  const { c, r, item, entry, at, scope } = x, session = x.session ?? { id: x.sessionId, status: "OPEN" };
  if (c.action === "SESSION_STATUS") {
    if (r.status !== c.status || session.status === c.status || session.status === "CLOSED") throw clinicalConflict("SESSION_STATUS_CONFLICT");
    if (!x.session) return ensureSession(tx, x, { status: c.status });
    return writeRow(tx, item, "QueueSession", session.id, { status: c.status, updatedAt: at });
  }
  if (r.entryId !== entry.id) throw clinicalConflict("QUEUE_RESULT_CONFLICT");
  if (c.action === "QUEUE_STATUS") {
    if (r.status !== c.status || r.queueNumber !== entry.queueNumber) throw clinicalConflict("QUEUE_RESULT_CONFLICT");
    assertLocalQueueTransition({ from: entry.status, to: c.status, sessionStatus: session.status,
      otherActive: await tx.queue.count({ where: { queueSessionId: session.id, id: { not: entry.id }, status: { in: ["CALLED", "SERVING"] } } }) > 0 });
    const statuses = { CALLED: "IN_QUEUE", SERVING: "IN_CONSULTATION", SKIPPED: "NO_SHOW", CANCELLED: "CANCELLED" };
    await writeRow(tx, item, "QueueEntry", entry.id, { status: c.status, updatedAt: at,
      ...(c.status === "CALLED" ? { calledAt: at } : c.status === "SERVING" ? { serviceStartedAt: at } : c.status === "SKIPPED" ? { skippedAt: at } : {}) });
    await writeRow(tx, item, "Appointment", x.visitId, { status: statuses[c.status], updatedAt: at });
    return writeRow(tx, item, "QueueSession", session.id, { currentlyServingNumber: ["CALLED", "SERVING"].includes(c.status)
      ? entry.queueNumber : session.currentlyServingNumber === entry.queueNumber ? null : session.currentlyServingNumber, updatedAt: at });
  }
  const priority = await tx.priorityRequest.findUnique({ where: { queueEntryId: entry.id } });
  if (priority) await unchanged(tx, scope, "PriorityRequest", priority.id, x.data.priorities.find(p => p.id === priority.id));
  assertLocalPriority({ queueStatus: entry.status, priorStatus: priority?.status, category: c.category ?? priority?.category,
    decision: c.action === "PRIORITY_REVIEW" ? c.decision : undefined });
  if (r.priorityStatus !== (c.decision ?? "PENDING")) throw clinicalConflict("PRIORITY_RESULT_CONFLICT");
  if (priority) await writeRow(tx, item, "PriorityRequest", priority.id, { status: c.decision, verificationNote: c.note ?? null, verifiedById: x.p.userId, verifiedAt: at });
  else await writeRow(tx, item, "PriorityRequest", item.row.operationId, { patientId: x.patientId, appointmentId: x.visitId, queueEntryId: entry.id,
    category: c.category, status: "PENDING", requestedAt: at, verifiedAt: null, verifiedById: null, verificationNote: null,
    documentFileName: null, documentMimeType: null, documentFileSize: null, documentStoragePath: null }, true);
}
