import { OFFLINE_SNAPSHOT_LIMITS } from "../../../shared/offlineSnapshotProtocol.js";

export function offlinePreparationFailureStatus(error, role) {
  return role === "DOCTOR_SECRETARY"
    && error?.response?.data?.details?.code === "OFFLINE_PATIENT_DIRECTORY_TOO_LARGE"
    ? "selection-required" : "unavailable";
}

export function mustStartFreshOfflinePreparation(error) {
  return ["OFFLINE_PREPARATION_CHANGED", "OFFLINE_SNAPSHOT_STALE", "OFFLINE_CLINIC_WINDOW_CHANGED"]
    .includes(error?.response?.data?.details?.code);
}

export function selectedSecretaryPatientIds(patientIds) {
  if (!Array.isArray(patientIds) || patientIds.length === 0
      || patientIds.length > OFFLINE_SNAPSHOT_LIMITS.selectedPatients
      || patientIds.some((id) => typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))
      || new Set(patientIds).size !== patientIds.length) {
    throw new Error(`Select 1–${OFFLINE_SNAPSHOT_LIMITS.selectedPatients} distinct existing patients online before preparing the secretary's offline queue.`);
  }
  return [...patientIds].sort();
}

export async function automaticPreparationSelection(options, ensureQueueSession, now = new Date()) {
  if (options.role === "OPD_STAFF") {
    return { clinicWindowId: null, queueSessionId: null, patientIds: [] };
  }

  const localTime = now.toLocaleTimeString("en-GB", {
    timeZone: "Asia/Manila", hour: "2-digit", minute: "2-digit", hour12: false,
  });
  const windows = [...(options.windows ?? [])].sort((a, b) => a.startTime.localeCompare(b.startTime));
  const selectedWindow = windows.find((window) => window.startTime <= localTime && localTime < window.endTime)
    ?? windows.find((window) => localTime < window.endTime);
  const clinicWindowId = selectedWindow?.id;
  if (!clinicWindowId) {
    throw new Error("No clinic window is available today. Open the clinic schedule online before the outage.");
  }

  let queueSessionId = null;
  if (options.role === "DOCTOR_SECRETARY") {
    queueSessionId = options.queueSessionId
      ?? (await ensureQueueSession(clinicWindowId)).queueSessionId;
    if (!queueSessionId) {
      throw new Error("Today's clinic queue could not be opened online before offline preparation.");
    }
  }
  return { clinicWindowId, queueSessionId, patientIds: [] };
}
