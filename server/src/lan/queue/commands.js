import { randomUUID } from "node:crypto";
import { assertLocalQueueAction, assertLocalQueueTransition, assertLocalArrival, assertLocalPriority } from "../../../../shared/localQueuePolicy.js";
import { encryptStorage } from "../security/envelopes.js";
import { queueConflict, stateKey, rowKey, scopeWhere } from "./contracts.js";
import { applyClinicalCommand } from "../clinical/diagnosis.js";
import { saveRegistrationDraft } from "../registrations/drafts.js";
import { saveBill } from "../billing/bills.js";
import { recordCash } from "../billing/cash.js";

const actionPolicy = { ARRIVE: "arrival", WALK_IN: "walk_in", QUEUE_STATUS: "queue_status", SESSION_STATUS: "session_status",
  PRIORITY_REQUEST: "priority", PRIORITY_REVIEW: "priority", SAVE_DIAGNOSIS: "diagnosis", COMPLETE_VISIT: "completion",
  SAVE_REGISTRATION_DRAFT: "registration_draft", SAVE_BILL: "billing", RECORD_CASH: "cash" };

export function assertPreparedSchedule(data, command, scope) {
  const schedule = data.schedules.find(row => row.id === command.scheduleId), day = scope.clinicDate.toISOString().slice(0, 10);
  const weekday = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][new Date(`${day}T00:00:00Z`).getUTCDay()];
  if (!schedule || !schedule.isActive || schedule.doctorId !== scope.doctorId || schedule.bookingMethod !== "SCHEDULE" ||
      schedule.dayOfWeek !== weekday || schedule.effectiveFrom.slice(0, 10) > day || schedule.effectiveUntil && schedule.effectiveUntil.slice(0, 10) < day ||
      command.startTime >= command.endTime || command.startTime < schedule.startTime || command.endTime > schedule.endTime ||
      data.exceptions.some(row => row.type === "UNAVAILABLE" && (!row.startTime || !row.endTime || command.startTime < row.endTime && command.endTime > row.startTime))) {
    throw queueConflict("Choose a prepared clinic schedule and valid consultation time.");
  }
}

export async function applyQueueCommand(tx, current, state, data, command, now, storage) {
  const scope = current.scope, where = scopeWhere(scope), key = stateKey(scope);
  assertLocalQueueAction(current.cap, actionPolicy[command.action]);
  if (state.revision !== BigInt(command.expectedRevision)) throw queueConflict();
  if (state.status === "CLOSED" && !["SAVE_BILL", "RECORD_CASH"].includes(command.action)) throw queueConflict("The clinic queue is closed.");
  let result;
  async function assign(visit) {
    if (state.status !== "OPEN") throw queueConflict("The clinic queue is paused.");
    if (await tx.localQueueEntry.count({ where: { ...where, patientId: visit.patientId, status: { in: ["WAITING", "CALLED", "SERVING"] } } })) {
      throw queueConflict("This patient already has an active queue entry.");
    }
    const queueNumber = state.lastIssuedNumber + 1;
    if (!Number.isSafeInteger(queueNumber) || queueNumber > 2147483647) throw queueConflict("Queue number limit reached.");
    const priority = data.priorities.find(row => row.appointmentId === visit.id && !row.queueEntryId);
    const entry = await tx.localQueueEntry.create({ data: { id: randomUUID(), ...where, visitId: visit.id, patientId: visit.patientId,
      queueNumber, status: "WAITING", priorityId: priority?.id, priorityCategory: priority?.category, priorityStatus: priority?.status } });
    await tx.localClinicVisit.update({ where: rowKey(scope, visit.id), data: { status: "IN_QUEUE", checkedInAt: visit.checkedInAt ?? now } });
    await tx.localQueueState.update({ where: key, data: { lastIssuedNumber: queueNumber } });
    return { entryId: entry.id, visitId: visit.id, queueNumber, status: entry.status };
  }
  if (command.action === "SAVE_BILL") {
    result = await saveBill(tx, current, data, command, now, storage);
  } else if (command.action === "RECORD_CASH") {
    result = await recordCash(tx, current, data, command, now, storage);
  } else if (command.action === "SAVE_REGISTRATION_DRAFT") {
    result = await saveRegistrationDraft(tx, current, command, now, storage);
  } else if (["SAVE_DIAGNOSIS", "COMPLETE_VISIT"].includes(command.action)) {
    result = await applyClinicalCommand(tx, current, state, data, command, now, storage);
  } else if (command.action === "ARRIVE") {
    const visit = await tx.localClinicVisit.findUnique({ where: rowKey(scope, command.appointmentId), include: { entry: true } });
    if (!visit || !data.selectedPatientIds.includes(visit.patientId)) throw queueConflict("Prepared appointment required.");
    if (visit.entry) throw queueConflict("This appointment already has a queue number.");
    assertLocalArrival({ ...visit, appointmentDate: current.cap.clinicDate }, now);
    result = await assign(visit);
  } else if (command.action === "WALK_IN") {
    if (!data.selectedPatientIds.includes(command.patientId)) throw queueConflict("Choose an existing prepared patient.");
    assertPreparedSchedule(data, command, scope);
    const id = randomUUID(), keyId = storage.activeKeyId;
    const visit = await tx.localClinicVisit.create({ data: { id, ...where, patientId: command.patientId,
      scheduleId: command.scheduleId, bookingPath: "SCHEDULE", source: "WALK_IN", startTime: command.startTime, endTime: command.endTime,
      status: "CHECKED_IN", checkedInAt: now, keyId,
      encryptedDetails: encryptStorage({ reasonForVisit: command.reasonForVisit }, storage.keys.get(keyId), `LOCAL_VISIT:${scope.id}:${scope.epoch}:${id}`) } });
    result = await assign(visit);
  } else if (command.action === "SESSION_STATUS") {
    if (state.status === command.status) throw queueConflict("The queue already has that status.");
    await tx.localQueueState.update({ where: key, data: { status: command.status } });
    result = { status: command.status };
  } else {
    const entry = await tx.localQueueEntry.findUnique({ where: rowKey(scope, command.entryId), include: { visit: true } });
    if (!entry || !data.selectedPatientIds.includes(entry.patientId)) throw queueConflict("Prepared queue entry required.");
    if (command.action === "QUEUE_STATUS") {
      const otherActive = await tx.localQueueEntry.count({ where: { ...where, id: { not: entry.id }, status: { in: ["CALLED", "SERVING"] } } });
      assertLocalQueueTransition({ from: entry.status, to: command.status, sessionStatus: state.status, otherActive: otherActive > 0 });
      const statuses = { CALLED: "IN_QUEUE", SERVING: "IN_CONSULTATION", SKIPPED: "NO_SHOW", CANCELLED: "CANCELLED" };
      await tx.localQueueEntry.update({ where: rowKey(scope, entry.id), data: { status: command.status, version: { increment: 1 },
        ...(command.status === "CALLED" ? { calledAt: now } : command.status === "SERVING" ? { consultationAt: now } : command.status === "SKIPPED" ? { skippedAt: now } : {}) } });
      await tx.localClinicVisit.update({ where: rowKey(scope, entry.visitId), data: { status: statuses[command.status] } });
      await tx.localQueueState.update({ where: key, data: { currentlyServingNumber: ["CALLED", "SERVING"].includes(command.status)
        ? entry.queueNumber : state.currentlyServingNumber === entry.queueNumber ? null : state.currentlyServingNumber } });
      result = { entryId: entry.id, status: command.status, queueNumber: entry.queueNumber };
    } else {
      assertLocalPriority({ queueStatus: entry.status, priorStatus: entry.priorityStatus, category: command.category ?? entry.priorityCategory,
        decision: command.action === "PRIORITY_REVIEW" ? command.decision : undefined });
      await tx.localQueueEntry.update({ where: rowKey(scope, entry.id), data: { priorityId: entry.priorityId ?? randomUUID(),
        priorityCategory: command.category ?? entry.priorityCategory, priorityStatus: command.decision ?? "PENDING", version: { increment: 1 } } });
      result = { entryId: entry.id, priorityStatus: command.decision ?? "PENDING" };
    }
  }
  const updated = await tx.localQueueState.update({ where: key, data: { revision: { increment: 1 } } });
  return { ...result, revision: String(updated.revision) };
}
