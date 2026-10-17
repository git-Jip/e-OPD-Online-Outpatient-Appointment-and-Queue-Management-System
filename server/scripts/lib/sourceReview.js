import { assessRows, validateManifest } from "./sourceSelection.js";

const key = (row) => `${row.type}:${row.id}`;
// Keep this allowlist at the packet boundary as well as the SQL projection.
const REVIEW_COLUMNS = {
  User: ["email", "status", "accountOrigin", "createdAt"],
  PatientProfile: ["firstName", "lastName", "dateOfBirth", "contactNumber", "hospitalPatientNumber"],
  DoctorProfile: ["firstName", "lastName", "licenseNumber", "specialization"],
  DoctorSecretaryProfile: ["firstName", "lastName", "employeeNumber"],
  StaffProfile: ["firstName", "lastName", "employeeNumber"],
  Administrator: ["firstName", "lastName", "employeeNumber"],
  Appointment: ["appointmentDate", "startTime", "status", "source"],
  MedicalRequest: ["requestType", "status", "createdAt", "documentFileName"],
  Payment: ["status", "amountDue", "amountPaid", "method", "createdAt"],
  QueueEntry: ["queueNumber", "status", "checkedInAt"],
  DoctorSchedule: ["dayOfWeek", "startTime", "effectiveFrom", "isActive"],
  QueueSession: ["queueDate", "status"],
  ServicePriceRule: ["code", "isActive"],
  PaymentLineItem: ["label", "amount"],
  PaymentCheckoutSession: ["lifecycle", "reconciliationStatus"],
  PriorityRequest: ["status", "requestedAt"],
};

export const reviewColumnsFor = (type) => REVIEW_COLUMNS[type] ?? [];

export function makeReviewPacket(manifest, rows, details) {
  const { entries } = validateManifest(manifest, rows);
  const issues = assessRows(rows);
  return {
    version: 1,
    snapshotDigest: manifest.snapshotDigest,
    approver: manifest.approver,
    entries: [...rows].sort((a, b) => key(a).localeCompare(key(b))).map((row) => ({
      type: row.type,
      id: row.id,
      disposition: entries.get(key(row)),
      issues: [...issues.get(key(row))].sort(),
      refs: [...row.refs].sort(),
      review: Object.fromEntries(reviewColumnsFor(row.type)
        .filter((column) => Object.hasOwn(details.get(key(row)) ?? {}, column))
        .map((column) => [column, details.get(key(row))[column]])),
    })),
  };
}
