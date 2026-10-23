import { createSnapshotProvider } from "../snapshotProvider.js";
import { principalActive } from "../checkpoints.js";
import { appointmentSchema, queueSchema, queueSessionSchema, scheduleSchema, prioritySchema, selectFields } from "../../lan/preparation/contracts.js";
import { canonical } from "../../lan/security/envelopes.js";
import { unchanged, clinicalConflict } from "./domainWrites.js";
import { finalStates } from "./context.js";

export const clinicalKinds = ["LOCAL_QUEUE_COMMAND", "LOCAL_DIAGNOSIS_SAVED", "LOCAL_VISIT_COMPLETED"];
export const waitingClinical = () => Object.assign(new Error("Clinical prerequisite is pending."), { clinicalWaiting: true });
const plain = value => JSON.parse(JSON.stringify(value));
export async function clinicalContext(tx, scope, item, earlier, storage, requireEntry = true) {
  const { row, operation: op } = item, p = op.payload, c = p.command, r = p.result;
  if (row.preparation.revokedAt || !await principalActive(tx, row.preparation)) throw clinicalConflict("CAPTURE_ACTOR_REQUIRES_REVIEW");
  if (c.operationId !== row.operationId || c.expectedRevision !== String(row.sequence - 1n) || r.revision !== String(row.sequence)) throw clinicalConflict("LOCAL_REVISION_CONFLICT");
  const snapshot = await createSnapshotProvider({ storage }).load(tx, row.preparationId, scope.checkpoint);
  const manifest = snapshot.manifest.payload, data = snapshot.projection;
  if (manifest.scopeId !== scope.id || manifest.serverId !== scope.serverId || manifest.epoch !== String(scope.epoch) ||
      manifest.checkpoint !== String(scope.checkpoint) || manifest.grantId !== row.preparationId || manifest.userId !== p.userId || manifest.deviceId !== p.deviceId) throw clinicalConflict("PREPARED_PROVENANCE_CONFLICT");
  let entryId = c.entryId ?? r.entryId;
  const entry = entryId ? await tx.queue.findUnique({ where: { id: entryId } }) : c.visitId ? await tx.queue.findUnique({ where: { appointmentId: c.visitId } }) : null;
  entryId ??= entry?.id;
  const producer = earlier.find(i => i.operation.payload.result.entryId === entryId && ["ARRIVE", "WALK_IN"].includes(i.operation.payload.command.action));
  const visitId = c.visitId ?? c.appointmentId ?? r.visitId ?? entry?.appointmentId ?? producer?.operation.payload.result.visitId;
  // The previous global journal item is an ordering link, not a dependency on
  // another patient's registration/bill. Require the actual clinical resource.
  const relevant = earlier.filter(other => clinicalKinds.includes(other.operation.kind) && (
    other.operation.payload.command.action === "SESSION_STATUS" ||
    visitId && [other.operation.payload.command.visitId, other.operation.payload.command.appointmentId, other.operation.payload.result.visitId].includes(visitId) ||
    entryId && [other.operation.payload.command.entryId, other.operation.payload.result.entryId].includes(entryId)));
  if (relevant.some(other => !finalStates.includes(other.row.work.state))) throw waitingClinical();
  const sessionId = data.queueSession?.id ?? scope.id;
  const session = await tx.queueSession.findUnique({ where: { doctorId_queueDate: { doctorId: scope.doctorId, queueDate: scope.clinicDate } } });
  if (session && session.id !== sessionId) throw clinicalConflict("CANONICAL_SESSION_CONFLICT");
  if (session) await unchanged(tx, scope, "QueueSession", session.id, data.queueSession);
  else if (data.queueSession) throw clinicalConflict("PREPARED_SESSION_MISSING");
  const visit = visitId ? await tx.appointment.findUnique({ where: { id: visitId } }) : null;
  const patientId = c.patientId ?? visit?.patientId;
  if (c.action !== "SESSION_STATUS") {
    const patient = patientId && data.patients.find(patient => patient.id === patientId);
    if (!patient || !data.selectedPatientIds.includes(patientId)) throw clinicalConflict("PREPARED_PATIENT_REQUIRED");
    const current = await tx.patient.findUnique({ where: { id: patientId }, select: { ...Object.fromEntries(Object.keys(patient).map(key => [key, true])), user: { select: { status: true, deletedAt: true } } } });
    const { user, ...facts } = current ?? {};
    if (user?.status !== "ACTIVE" || user.deletedAt || canonical(plain(facts)) !== canonical(patient) ||
      await tx.archive.count({ where: { entityType: "PATIENT", entityId: patientId, restoredAt: null } })) throw clinicalConflict("PREPARED_PATIENT_CHANGED");
    if (visit) {
      if (visit.doctorId !== scope.doctorId || +visit.appointmentDate !== +scope.clinicDate) throw clinicalConflict("VISIT_SCOPE_CONFLICT");
      await unchanged(tx, scope, "Appointment", visit.id, data.appointments.find(a => a.id === visit.id));
    } else if (data.appointments.some(a => a.id === visitId)) throw clinicalConflict("PREPARED_VISIT_MISSING");
    else if (c.action !== "WALK_IN") throw waitingClinical();
    if (entry) {
      if (entry.queueSessionId !== sessionId || entry.appointmentId !== visitId || entry.patientId !== patientId) throw clinicalConflict("QUEUE_IDENTITY_CONFLICT");
      await unchanged(tx, scope, "QueueEntry", entry.id, data.queues.find(q => q.id === entry.id));
    } else if (data.queues.some(q => q.id === entryId)) throw clinicalConflict("PREPARED_QUEUE_MISSING");
    else if (requireEntry && !["ARRIVE", "WALK_IN"].includes(c.action)) throw waitingClinical();
  }
  return { scope, item, p, c, r, data, session, sessionId, visit, visitId, entry, entryId, patientId, earlier, at: row.capturedAt };
}
export const clinicalSelect = { appointment: selectFields(appointmentSchema), queue: selectFields(queueSchema),
  session: selectFields(queueSessionSchema), schedule: selectFields(scheduleSchema), priority: selectFields(prioritySchema) };
