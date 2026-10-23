import { canonical, hash, verifyEnvelope } from "../security/envelopes.js";
import { MAX_BYTES, manifestSchema, projectionSchema } from "./contracts.js";

export const snapshotAad = p => canonical({ kind: "PREPARED_SNAPSHOT_STORAGE", grantId: p.grantId, scopeId: p.scopeId,
  epoch: p.epoch, checkpoint: p.checkpoint, dataHash: p.dataHash });

export function verifySnapshot(snapshot, cap, keys, now, checkpoint = cap.checkpoint, initial = true) {
  if (Buffer.byteLength(canonical(snapshot)) > MAX_BYTES) throw new Error("Prepared snapshot exceeds byte bound.");
  const expected = { kind: "PREPARED_SNAPSHOT", issuer: "eopd-cloud", audience: cap.audience, checkpoint: String(checkpoint) };
  for (const name of ["serverId", "scopeId", "doctorId", "clinicDate", "epoch", "grantId", "userId", "deviceId", "roleCode", "permission"]) expected[name] = cap[name];
  const p = manifestSchema.parse(verifyEnvelope(snapshot.manifest, keys, expected, now));
  if (p.expiresAt > cap.expiresAt || initial && (hash(canonical(snapshot.manifest)) !== cap.manifestHash ||
      p.issuedAt !== cap.issuedAt || p.expiresAt !== cap.expiresAt)) throw new Error("Prepared manifest does not match the grant.");
  const data = projectionSchema.parse(snapshot.projection);
  const ids = data.patients.map(row => row.id).sort();
  if (hash(canonical(data)) !== p.dataHash || canonical(ids) !== canonical(data.selectedPatientIds) ||
      canonical(ids) !== canonical(p.selectedPatientIds) || new Set(ids).size !== ids.length) throw new Error("Prepared selection/hash mismatch.");
  const dayMatches = value => value.slice(0, 10) === p.clinicDate;
  const visits = new Map(data.appointments.map(row => [row.id, row])), queues = new Map(data.queues.map(row => [row.id, row]));
  const visitIds = new Set(visits.keys()), queueIds = new Set(queues.keys());
  if (data.appointments.some(row => row.doctorId !== p.doctorId || !dayMatches(row.appointmentDate) || !ids.includes(row.patientId)) ||
      data.queues.some(row => !ids.includes(row.patientId) || visits.get(row.appointmentId)?.patientId !== row.patientId || row.queueSessionId !== data.queueSession?.id) ||
      data.queueSession && (data.queueSession.doctorId !== p.doctorId || !dayMatches(data.queueSession.queueDate)) ||
      [...data.schedules, ...data.exceptions, ...data.rates].some(row => row.doctorId !== p.doctorId) ||
      data.exceptions.some(row => !dayMatches(row.exceptionDate)) || data.bills.some(row => !visitIds.has(row.appointmentId)) ||
      data.priorities.some(row => !ids.includes(row.patientId) || !(visitIds.has(row.appointmentId) || queueIds.has(row.queueEntryId)) ||
        row.appointmentId && visits.get(row.appointmentId)?.patientId !== row.patientId || row.queueEntryId && queues.get(row.queueEntryId)?.patientId !== row.patientId ||
        row.appointmentId && row.queueEntryId && queues.get(row.queueEntryId)?.appointmentId !== row.appointmentId)) {
    throw new Error("Prepared records cross their authorized doctor/day/selection.");
  }
  return { manifest: snapshot.manifest, projection: data, binding: p };
}
