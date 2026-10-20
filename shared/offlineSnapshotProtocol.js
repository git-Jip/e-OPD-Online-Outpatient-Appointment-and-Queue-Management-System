// Transfer/storage budgets for protocol v1, not limits on clinic operations.
// Exceeding one refuses the whole preparation; no roster is silently truncated.
export const OFFLINE_SNAPSHOT_LIMITS = Object.freeze({
  selectedPatients: 100, patients: 600, visits: 500, queue: 500, rates: 200,
  discounts: 100, schedules: 100, exceptions: 100, bytes: 2 * 1024 * 1024,
});
export const OFFLINE_SNAPSHOT_SECTIONS = Object.freeze({
  OPD_STAFF: ["clinic", "registration"],
  DOCTOR_SECRETARY: ["clinic", "patients", "visits", "queue", "rates", "discounts", "schedules"],
  DOCTOR: ["clinic", "patients", "visits"],
});
