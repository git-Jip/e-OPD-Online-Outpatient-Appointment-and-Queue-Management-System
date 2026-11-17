import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { readMfaKey } from "../src/security/applicationMfaCrypto.js";
import { migrationStagingDisabledSettings } from "../src/security/migrationStagingPolicy.js";
import { hospitalBackupConnection } from "../src/services/hospitalBackupConnection.js";

export const migrationStagingReference = "qvpucgnkstqnomfopqwm";
const authReference = "khqovdlsgzjyfzmuckyy";

export function isMigrationStagingChecksumValid(checksum, sql) {
  const normalized = sql.toString().replaceAll("\r\n", "\n");
  return [normalized, normalized.replaceAll("\n", "\r\n")].some(text =>
    createHash("sha256").update(text).digest("hex") === checksum);
}

function requireSetting(valid, field) {
  if (!valid) throw new Error(`Migration staging configuration rejected: ${field}.`);
}

export function assertMigrationStagingEnvironment(config = process.env) {
  requireSetting(config.EOPD_MIGRATION_STAGING === "enabled", "EOPD_MIGRATION_STAGING");
  requireSetting(!config.EOPD_MIGRATION_CLINIC_WRITES ||
    ["disabled", "enabled"].includes(config.EOPD_MIGRATION_CLINIC_WRITES), "EOPD_MIGRATION_CLINIC_WRITES");
  requireSetting(config.NODE_ENV === "production", "NODE_ENV");
  requireSetting(config.EOPD_APPLICATION_MFA_RELEASE === "enabled", "EOPD_APPLICATION_MFA_RELEASE");
  requireSetting(!config.EOPD_APPLICATION_MFA_LOCAL_PROBE ||
    config.EOPD_APPLICATION_MFA_LOCAL_PROBE === "disabled", "EOPD_APPLICATION_MFA_LOCAL_PROBE");
  requireSetting(config.NODE_EXTRA_CA_CERTS === "certs/supabase-root-2021.crt", "NODE_EXTRA_CA_CERTS");
  for (const field of migrationStagingDisabledSettings) requireSetting(!config[field]?.trim(), field);
  for (const field of ["EOPD_OFFSITE_BACKUP_RELEASE", "EOPD_HOSPITAL_BACKUP_REMOTE"]) {
    requireSetting(!config[field] || config[field] === "disabled", field);
  }
  requireSetting(config.STORAGE_DRIVER === "supabase", "STORAGE_DRIVER");
  requireSetting(config.SUPABASE_URL === `https://${migrationStagingReference}.supabase.co`, "SUPABASE_URL");
  requireSetting(config.SUPABASE_STORAGE_BUCKET === "e-opd-migration-test", "SUPABASE_STORAGE_BUCKET");
  requireSetting(/^sb_secret_[A-Za-z0-9_-]{10,}$/.test(config.SUPABASE_SERVICE_ROLE_KEY ?? ""), "SUPABASE_SERVICE_ROLE_KEY");
  let connection;
  try {
    connection = hospitalBackupConnection(config.DATABASE_URL, {
      allowRemote: true, supabaseUrl: config.SUPABASE_URL,
    });
  } catch { requireSetting(false, "DATABASE_URL"); }
  requireSetting(connection.remote, "DATABASE_URL");
  requireSetting(config.SUPABASE_AUTH_URL === `https://${authReference}.supabase.co`, "SUPABASE_AUTH_URL");
  requireSetting(/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(config.SUPABASE_AUTH_PUBLISHABLE_KEY ?? ""),
    "SUPABASE_AUTH_PUBLISHABLE_KEY");
  requireSetting((config.JWT_SECRET?.length ?? 0) >= 32, "JWT_SECRET");
  requireSetting((config.BACKUP_ENCRYPTION_KEY?.length ?? 0) >= 32 &&
    config.BACKUP_ENCRYPTION_KEY !== config.JWT_SECRET, "BACKUP_ENCRYPTION_KEY");
  try { readMfaKey(config); } catch { requireSetting(false, "MFA_ENCRYPTION_KEY"); }
  let client;
  try { client = new URL(config.CLIENT_URL); } catch { requireSetting(false, "CLIENT_URL"); }
  requireSetting(client.origin === config.CLIENT_URL &&
    (client.origin === "http://localhost:6174" ||
      (client.protocol === "https:" && /^[a-z0-9-]+\.onrender\.com$/.test(client.hostname) && !client.port)),
  "CLIENT_URL");
  requireSetting(/^[a-f0-9]{32}$/i.test(config.R2_ACCOUNT_ID ?? ""), "R2_ACCOUNT_ID");
  requireSetting(Boolean(config.R2_ACCESS_KEY_ID?.trim()), "R2_ACCESS_KEY_ID");
  requireSetting(Boolean(config.R2_SECRET_ACCESS_KEY?.trim()), "R2_SECRET_ACCESS_KEY");
  requireSetting(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(config.R2_PROFILE_PICTURE_BUCKET ?? ""),
    "R2_PROFILE_PICTURE_BUCKET");
  return connection;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    assertMigrationStagingEnvironment();
    process.stdout.write("Migration staging configuration passed.\n");
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
