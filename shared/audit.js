export const auditOutcomes = ["SUCCESS", "FAILED", "DENIED", "UNKNOWN"];
const patientPaymentActions = ["PATIENT_CASH_ONSITE_SELECTED", "PATIENT_ONLINE_PAYMENT_SELECTED"];
const patientVisitActions = ["PATIENT_CLINIC_QUEUE_JOINED"];
const patientDocumentActions = ["PATIENT_MAILBOX_DOCUMENT_DELETED"];
const priorityDocumentActions = ["PRIORITY_DOCUMENT_DOWNLOAD_STARTED"];
export const auditCategories = [
  { value: "SECURITY", label: "Accounts and security", prefixes: ["AUTH_", "USER_", "ROLE_", "ADMIN_SIGN_", "MFA_", "PASSWORD_"] },
  { value: "PATIENTS", label: "Patient records", prefixes: ["PATIENT_", "WALK_IN_", "DUPLICATE_", "BULK_PATIENT_"], excludedActions: [...patientPaymentActions, ...patientVisitActions, ...patientDocumentActions] },
  { value: "VISITS", label: "Appointments and queue", prefixes: ["APPOINTMENT_", "QUEUE_", "PRIORITY_"], actions: patientVisitActions, excludedActions: priorityDocumentActions },
  { value: "DOCUMENTS", label: "Medical documents", prefixes: ["MEDICAL_", "DOCTOR_SIGNATURE_"], actions: [...patientDocumentActions, ...priorityDocumentActions] },
  { value: "PAYMENTS", label: "Payments", prefixes: ["PAYMENT_", "PAYMONGO_"], actions: patientPaymentActions },
  { value: "CONFIGURATION", label: "Configuration", prefixes: ["PROFILE_", "DOCTOR_PROFILE_", "SECRETARY_PROFILE_", "STAFF_PROFILE_", "DOCTOR_SCHEDULE_", "DOCTOR_UNAVAILABILITY_", "DOCTOR_PRICE_", "SERVICE_PRICE_", "DOCTOR_SPECIALIZATION_", "DOCTOR_SUB_SPECIALIZATION_"] },
  { value: "EXPORTS", label: "Reports and backups", prefixes: ["REPORT_", "BACKUP_", "AUDIT_TRAIL_"] },
];

export function auditActionLabel(action) {
  const text = String(action ?? "").replaceAll("_", " ").toLowerCase();
  return text ? text[0].toUpperCase() + text.slice(1) : "Unknown action";
}
