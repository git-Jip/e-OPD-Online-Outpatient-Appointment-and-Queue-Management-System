import { queueConflict, stateKey, scopeWhere } from "./contracts.js";
import { orderQueueBoard } from "../../../../shared/queueOrder.js";
import { readDiagnosis } from "../clinical/diagnosis.js";
import { registrationDraftSnapshot } from "../registrations/drafts.js";
import { billingSnapshot } from "../billing/context.js";

export async function initializeQueue(tx, scope, data) {
  let state = await tx.localQueueState.findUnique({ where: stateKey(scope) });
  if (state) {
    if (state.initializedCheckpoint !== scope.checkpoint) throw queueConflict("Prepared queue checkpoint changed.");
    return state;
  }
  const session = data.queueSession, numbers = data.queues.map(row => row.queueNumber);
  if (numbers.some(number => !Number.isSafeInteger(number) || number < 1) ||
      session && Math.max(0, ...numbers) > session.lastIssuedNumber || !session && numbers.length) throw queueConflict("Prepared queue needs review.");
  state = await tx.localQueueState.create({ data: { ...scopeWhere(scope), canonicalSessionId: session?.id,
    initializedCheckpoint: scope.checkpoint, status: session?.status ?? "OPEN", lastIssuedNumber: session?.lastIssuedNumber ?? 0,
    currentlyServingNumber: session?.currentlyServingNumber } });
  for (const visit of data.appointments) await tx.localClinicVisit.create({ data: {
    id: visit.id, ...scopeWhere(scope), canonicalAppointmentId: visit.id, patientId: visit.patientId,
    scheduleId: visit.scheduleId, bookingPath: visit.bookingPath, source: visit.source,
    startTime: visit.startTime, endTime: visit.endTime, status: visit.status,
    checkedInAt: visit.checkedInAt ? new Date(visit.checkedInAt) : null,
  } });
  for (const entry of data.queues) {
    const priority = data.priorities.find(row => row.queueEntryId === entry.id || row.appointmentId === entry.appointmentId);
    await tx.localQueueEntry.create({ data: { id: entry.id, ...scopeWhere(scope), visitId: entry.appointmentId,
      patientId: entry.patientId, queueNumber: entry.queueNumber, status: entry.status,
      calledAt: entry.calledAt ? new Date(entry.calledAt) : null, consultationAt: entry.serviceStartedAt ? new Date(entry.serviceStartedAt) : null,
      completedAt: entry.completedAt ? new Date(entry.completedAt) : null, skippedAt: entry.skippedAt ? new Date(entry.skippedAt) : null,
      priorityId: priority?.id, priorityCategory: priority?.category, priorityStatus: priority?.status } });
  }
  return state;
}

export async function queueSnapshot(tx, current, data, storage) {
  const scope = current.scope, state = await initializeQueue(tx, scope, data);
  const canReadClinical = ["DOCTOR", "DOCTOR_SECRETARY"].includes(current.cap.roleCode);
  const visits = await tx.localClinicVisit.findMany({ where: scopeWhere(scope), include: {
    entry: true, completion: canReadClinical, diagnoses: canReadClinical ? { orderBy: { version: "desc" }, take: 1 } : false,
  } });
  const clinical = new Map();
  const preparedPatients = new Set(data.selectedPatientIds);
  if (canReadClinical) {
    for (const visit of visits.filter(row => row.entry && preparedPatients.has(row.patientId))) clinical.set(visit.id, {
      ...await readDiagnosis(tx, scope, visit, data, storage, visit.diagnoses[0]), billingEligible: Boolean(visit.completion),
      completionPendingCloud: Boolean(visit.completion),
    });
  }
  const names = new Map(data.patients.map(patient => [patient.id, [patient.firstName, patient.middleName, patient.lastName].filter(Boolean).join(" ")]));
  const entries = orderQueueBoard(visits.filter(visit => visit.entry).map(visit => ({ ...visit.entry,
    appointment: { bookingPath: visit.bookingPath, startTime: visit.startTime },
    priorityRequest: visit.entry.priorityId ? { category: visit.entry.priorityCategory, status: visit.entry.priorityStatus } : null,
    appointmentId: visit.id, patientId: visit.patientId, name: names.get(visit.patientId),
    startTime: visit.startTime, endTime: visit.endTime, bookingPath: visit.bookingPath,
    ...clinical.get(visit.id),
  }))).filter(entry => preparedPatients.has(entry.patientId)).map(({ appointment: _appointment, priorityRequest, ...entry }) => ({ ...entry, epoch: String(entry.epoch),
    version: String(entry.version), priority: priorityRequest }));
  return { scopeId: scope.id, epoch: String(scope.epoch), doctorId: scope.doctorId,
    clinicDate: current.cap.clinicDate, roleCode: current.cap.roleCode, revision: String(state.revision), writeReady: true,
    registrationDrafts: await registrationDraftSnapshot(tx, current, storage),
    billing: await billingSnapshot(tx, current, data, storage, visits, names),
    session: { status: state.status, currentlyServingNumber: state.currentlyServingNumber, lastIssuedNumber: state.lastIssuedNumber }, entries,
    arrivals: visits.filter(visit => preparedPatients.has(visit.patientId) && !visit.entry && ["CONFIRMED", "CHECKED_IN"].includes(visit.status)).map(visit => ({
      id: visit.id, patientId: visit.patientId, name: names.get(visit.patientId), status: visit.status,
      startTime: visit.startTime, endTime: visit.endTime, bookingPath: visit.bookingPath })),
    patients: data.patients.map(patient => ({ id: patient.id, name: names.get(patient.id) })),
    schedules: data.schedules.filter(row => row.isActive && row.bookingMethod === "SCHEDULE").map(row => ({ id: row.id, startTime: row.startTime, endTime: row.endTime })),
  };
}
