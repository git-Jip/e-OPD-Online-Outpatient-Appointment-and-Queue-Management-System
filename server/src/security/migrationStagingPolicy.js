import { submitPatientPaymentSchema } from "../common/validators/paymentSchemas.js";

// Staging uses existing identities, but never receives production Auth admin,
// payment, messaging, or hospital backup credentials.
export const migrationStagingDisabledSettings = Object.freeze([
  "SUPABASE_AUTH_SECRET_KEY", "PAYMONGO_PUBLIC_KEY", "PAYMONGO_SECRET_KEY",
  "PAYMONGO_WEBHOOK_SECRET", "PHILSMS_API_TOKEN", "PHILSMS_SENDER_ID",
  "SMTP_HOST", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "B2_KEY_ID",
  "B2_APPLICATION_KEY", "EOPD_HOSPITAL_BACKUP_CONFIG", "EOPD_RELEASE_TARGET",
  "EOPD_DEFENSE_PREVIEW", "EOPD_APPLICATION_MFA_PROBE_TOKEN",
]);

const sessionPosts = new Set([
  "/api/auth/password-login", "/api/auth/session/revoke",
  "/api/auth/mfa/verify", "/api/auth/mfa/step-up",
]);

// Only these application workflows write to the isolated test database/storage.
// Provider callbacks, account administration, R2 photos, PWA replay and recovery
// operations remain blocked even when clinic testing is enabled.
const id = "[0-9a-f-]{36}";
const routes = patterns => patterns.map(pattern => new RegExp(`^${pattern}$`));
const patientPaymentChoiceRoute = new RegExp(`^/api/patient/payments/${id}/pay$`);
const clinicRoutes = {
  POST: routes([
    "/api/patient/appointments", "/api/patient/feedback", "/api/patient/feedback/dismiss",
    "/api/patient/medical-requests", "/api/doctor/schedules", "/api/doctor/schedules/batch",
    "/api/doctor/unavailability", "/api/doctor/managed-concerns", "/api/doctor/queues/auto-assign",
    `/api/doctor/appointments/${id}/(?:queue|call|payment)`,
    `/api/doctor/medical-requests/${id}/(?:payment|document|certificate/preview|certificate/finalize)`,
    "/api/doctor/priority-requests", "/api/doctor/certificates", "/api/doctor/certificates/preview",
    `/api/doctor/certificates/from-request/${id}`,
    `/api/doctor/certificates/${id}/(?:preview|finalize)`,
  ]),
  PUT: routes([
    "/api/doctor/profile/signature",
    `/api/doctor/schedules/${id}`, `/api/doctor/managed-concerns/${id}`,
    `/api/doctor/certificates/${id}`, `/api/doctor/medical-requests/${id}/certificate`,
  ]),
  PATCH: routes([
    `/api/patient/appointments/${id}/cancel`, `/api/patient/medical-requests/${id}/(?:read|cancel)`,
    `/api/doctor/appointments/${id}/(?:diagnosis|no-show|cancel|review)`,
    `/api/doctor/queues/${id}/status`, `/api/doctor/queue-sessions/${id}/status`,
    `/api/doctor/priority-requests/${id}/verify`, `/api/doctor/payments/${id}/verify`,
    `/api/doctor/medical-requests/${id}(?:/(?:release|fulfill))?`,
    `/api/doctor/certificates/${id}/(?:layout|release)`,
    `/api/staff/appointments/${id}`, `/api/admin/feedback/${id}`,
    "/api/notifications/read-all", `/api/notifications/${id}/read`,
  ]),
  DELETE: routes([
    "/api/doctor/profile/signature",
    `/api/doctor/schedules/${id}`, `/api/doctor/unavailability/${id}`,
    `/api/doctor/managed-concerns/${id}`, "/api/notifications/read",
  ]),
};

export function migrationStagingClinicWritesEnabled(config = process.env) {
  return config.EOPD_MIGRATION_STAGING === "enabled" && config.EOPD_MIGRATION_CLINIC_WRITES === "enabled";
}

export function isMigrationStagingRequestAllowed({ method, path, body }, config = process.env) {
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return true;
  // Express routes are case insensitive and accept a trailing slash by default.
  const route = path.toLowerCase().replace(/\/$/, "");
  if (method === "POST" && route === "/api/auth/supabase/sync") {
    return !body?.mode || body.mode === "sign-in";
  }
  if (method === "POST" && sessionPosts.has(route)) return true;
  if (!migrationStagingClinicWritesEnabled(config)) return false;
  if (method === "PATCH" && patientPaymentChoiceRoute.test(route)) {
    // A patient chooses onsite collection; only the secretary records money received.
    const input = submitPatientPaymentSchema.safeParse(body);
    return input.success && input.data.method === "CASH" && input.data.amountPaid === 0;
  }
  return clinicRoutes[method]?.some?.(pattern => pattern.test(route)) ?? false;
}

export function createMigrationStagingMiddleware(config = process.env) {
  return function migrationStagingBoundary(req, res, next) {
    res.set("Cache-Control", "no-store");
    if (isMigrationStagingRequestAllowed(req, config)) return next();
    const clinicTesting = migrationStagingClinicWritesEnabled(config);
    return res.status(403).json({
      message: clinicTesting
        ? "This action is unavailable in clinic testing. Booking, queue, consultation, onsite payment, and feedback actions are enabled."
        : "This migration test service allows viewing records and signing in. Changes are disabled.",
      details: { code: clinicTesting ? "MIGRATION_STAGING_ACTION_DISABLED" : "MIGRATION_STAGING_READ_ONLY" },
    });
  };
}

export const migrationStagingMiddleware = createMigrationStagingMiddleware();
