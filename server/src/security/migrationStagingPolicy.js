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

export function isMigrationStagingRequestAllowed({ method, path, body }) {
  if (["GET", "HEAD", "OPTIONS"].includes(method)) return true;
  // Express routes are case insensitive and accept a trailing slash by default.
  const route = path.toLowerCase().replace(/\/$/, "");
  if (method !== "POST") return false;
  if (route === "/api/auth/supabase/sync") {
    return !body?.mode || body.mode === "sign-in";
  }
  return sessionPosts.has(route);
}

export function migrationStagingMiddleware(req, res, next) {
  res.set("Cache-Control", "no-store");
  if (isMigrationStagingRequestAllowed(req)) return next();
  return res.status(403).json({
    message: "This migration test service allows viewing records and signing in. Changes are disabled.",
    details: { code: "MIGRATION_STAGING_READ_ONLY" },
  });
}
