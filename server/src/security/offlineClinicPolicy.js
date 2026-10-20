import { getBusinessDateText } from "../common/utils/date.js";
import { AppError } from "../common/utils/AppError.js";

const maximumAccessMs = 12 * 60 * 60 * 1000;
const hospitalDayMs = 24 * 60 * 60 * 1000;
const roleActions = Object.freeze({
  OPD_STAFF: Object.freeze(["patient.registration"]),
  DOCTOR_SECRETARY: Object.freeze(["queue.history", "bill.draft", "cash.capture"]),
  DOCTOR: Object.freeze(["diagnosis.draft"]),
});

// These are protocol limits, not an authorization grant. Current permissions,
// assignment, prepared entities and signed device provenance still need checks.
export function getOfflineRolePolicy(role) {
  if (typeof role !== "string" || !Object.hasOwn(roleActions, role)) {
    throw new AppError("Offline clinic work is unavailable for this role.", 403, {
      code: "OFFLINE_ROLE_NOT_ALLOWED",
    });
  }
  return {
    protocolVersion: 1,
    role,
    supportedActionKinds: [...roleActions[role]],
    hospitalTimeZone: "Asia/Manila",
    maximumAccessHours: 12,
  };
}

export function assertOfflineActionRole(role, actionKind) {
  const policy = getOfflineRolePolicy(role);
  if (!policy.supportedActionKinds.includes(actionKind)) {
    throw new AppError("Your role cannot capture this offline action.", 403, {
      code: "OFFLINE_ACTION_NOT_ALLOWED",
    });
  }
}

function timestamp(value, field) {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) {
    throw new AppError(`A valid ${field} is required.`, 400, {
      code: "OFFLINE_INVALID_ACCESS_WINDOW",
    });
  }
  return value.getTime();
}

// Server-only calculation. Pass the applicable clinic end resolved from server
// schedules, never an end time supplied by the preparing browser.
export function calculateOfflineAccessWindow({ role, preparedAt, clinicEndsAt }) {
  getOfflineRolePolicy(role);
  const preparedMs = timestamp(preparedAt, "preparation time");
  const clinicDate = getBusinessDateText(preparedAt);
  // The hospital uses Philippine Standard Time (UTC+08:00), without DST.
  const dayEndsMs = timestamp(new Date(
    new Date(`${clinicDate}T00:00:00+08:00`).getTime() + hospitalDayMs,
  ), "hospital day end time");
  let boundaryMs = dayEndsMs;
  if (role !== "OPD_STAFF") {
    boundaryMs = timestamp(clinicEndsAt, "clinic end time");
    if (boundaryMs > dayEndsMs) {
      throw new AppError("The clinic must end within the prepared hospital day.", 400, {
        code: "OFFLINE_INVALID_ACCESS_WINDOW",
      });
    }
  }
  if (boundaryMs <= preparedMs) {
    throw new AppError("The clinic day has already ended.", 409, {
      code: "OFFLINE_CLINIC_DAY_ENDED",
    });
  }
  return {
    clinicDate,
    preparedAt: new Date(preparedMs),
    expiresAt: new Date(Math.min(boundaryMs, preparedMs + maximumAccessMs)),
  };
}
