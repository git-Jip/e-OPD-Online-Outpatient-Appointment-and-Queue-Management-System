import { enqueueOfflineAction } from "../actionQueue.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash = /^[0-9a-f]{64}$/;

export function eligibleDoctorVisits(snapshot, session) {
  if (session?.role !== "DOCTOR" || !session.actionKinds?.includes("diagnosis.draft")
      || snapshot?.manifest?.identity?.role !== "DOCTOR"
      || snapshot.manifest.identity.ownerUserId !== session.identity?.ownerUserId
      || snapshot.manifest.identity.deviceId !== session.identity?.deviceId
      || snapshot.manifest.identity.grantId !== session.grantId
      || snapshot.manifest.identity.doctorId !== session.doctorId
      || snapshot.manifest.identity.clinicDate !== session.clinicDate) return [];
  const patients = new Set(session.scope?.patientIds ?? []);
  const appointments = new Set(session.scope?.appointmentIds ?? []);
  const preparedPatients = new Set(snapshot.sections.patients.map((patient) => patient.id));
  return snapshot.sections.visits.filter((visit) => visit.canDraftDiagnosis === true
    && uuid.test(visit.id) && uuid.test(visit.patientId) && visit.doctorId === session.doctorId
    && patients.has(visit.patientId) && preparedPatients.has(visit.patientId) && appointments.has(visit.id)
    && typeof visit.updatedAt === "string" && Number.isFinite(Date.parse(visit.updatedAt))
    && hash.test(visit.baseDiagnosisHash ?? ""));
}

export function validateDoctorDiagnosis(value) {
  const diagnosis = typeof value === "string" ? value.trim() : "";
  if (diagnosis.length < 3 || diagnosis.length > 1000) throw new Error("Enter 3 to 1000 diagnosis characters.");
  return diagnosis;
}

export async function saveDoctorDiagnosisDraft(session, snapshot, appointmentId, text) {
  const visit = eligibleDoctorVisits(snapshot, session).find((row) => row.id === appointmentId);
  if (!visit) throw new Error("Choose an eligible appointment in this doctor's prepared clinic.");
  const diagnosis = validateDoctorDiagnosis(text);
  const capturedAt = await session.checkAccess();
  if (!capturedAt) throw new Error("The verified offline clock is unavailable.");
  const payload = { doctorId: session.doctorId, appointmentId: visit.id,
    baseAppointmentUpdatedAt: visit.updatedAt, baseDiagnosisHash: visit.baseDiagnosisHash, diagnosis };
  return enqueueOfflineAction(session, { kind: "diagnosis.draft", payload, capturedAt });
}
