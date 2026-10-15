import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIP } from "node:net";
import { readMfaKey } from "../src/security/applicationMfaCrypto.js";

const PRODUCTION_REF = "khqovdlsgzjyfzmuckyy";

function requireSetting(valid, name) {
  if (!valid) throw new Error(`Production configuration rejected: ${name}.`);
}

function parseUrl(value, name) {
  try {
    return new URL(value);
  } catch {
    throw new Error(`Production configuration rejected: ${name}.`);
  }
}

function exactOrigin(url, hostname) {
  return url.protocol === "https:" && url.hostname === hostname &&
    url.pathname === "/" && !url.port && !url.username && !url.password &&
    !url.search && !url.hash;
}

export function assertProductionEnvironment(config = process.env) {
  requireSetting(config.EOPD_APPLICATION_MFA_RELEASE === "enabled", "EOPD_APPLICATION_MFA_RELEASE");
  requireSetting(config.EOPD_APPLICATION_MFA_LOCAL_PROBE !== "enabled", "EOPD_APPLICATION_MFA_LOCAL_PROBE");
  requireSetting(!config.EOPD_APPLICATION_MFA_PROBE_TOKEN, "EOPD_APPLICATION_MFA_PROBE_TOKEN");
  let validMfaKey = true;
  try {
    readMfaKey(config);
  } catch {
    validMfaKey = false;
  }
  requireSetting(validMfaKey, "MFA_ENCRYPTION_KEY");
  requireSetting(config.EOPD_RELEASE_TARGET === "production", "EOPD_RELEASE_TARGET");
  requireSetting(config.NODE_ENV === "production", "NODE_ENV");
  requireSetting(config.STORAGE_DRIVER === "supabase", "STORAGE_DRIVER");
  requireSetting(config.NODE_EXTRA_CA_CERTS === "certs/supabase-root-2021.crt", "NODE_EXTRA_CA_CERTS");

  const database = parseUrl(config.DATABASE_URL, "DATABASE_URL");
  let username;
  try {
    username = decodeURIComponent(database.username);
  } catch {
    throw new Error("Production configuration rejected: DATABASE_URL.");
  }
  const direct = database.hostname === `db.${PRODUCTION_REF}.supabase.co` &&
    username === "postgres" && (database.port || "5432") === "5432";
  const pooler = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(database.hostname) &&
    username === `postgres.${PRODUCTION_REF}` && (database.port || "5432") === "5432";
  const options = [...database.searchParams];
  requireSetting(
    ["postgres:", "postgresql:"].includes(database.protocol) &&
      (direct || pooler) && database.pathname === "/postgres" &&
      Boolean(database.password) && !database.hash &&
      database.searchParams.get("sslmode") === "verify-full" &&
      options.every(([key, value]) =>
        (key === "sslmode" && value === "verify-full") ||
        (key === "schema" && value === "public")) &&
      new Set(options.map(([key]) => key)).size === options.length,
    "DATABASE_URL",
  );

  const storage = parseUrl(config.SUPABASE_URL, "SUPABASE_URL");
  requireSetting(exactOrigin(storage, `${PRODUCTION_REF}.supabase.co`), "SUPABASE_URL");
  requireSetting(Boolean(config.SUPABASE_SERVICE_ROLE_KEY?.trim()), "SUPABASE_SERVICE_ROLE_KEY");
  requireSetting(config.SUPABASE_STORAGE_BUCKET === "e-opd-medical-requests", "SUPABASE_STORAGE_BUCKET");

  const client = parseUrl(config.CLIENT_URL, "CLIENT_URL");
  requireSetting(
    client.protocol === "https:" && client.pathname === "/" &&
      !client.port && !client.username && !client.password &&
      !client.search && !client.hash && client.hostname.includes(".") &&
      isIP(client.hostname) === 0 &&
      client.hostname !== "vercel.app" &&
      !client.hostname.endsWith(".vercel.app") &&
      client.hostname !== "onrender.com" &&
      !client.hostname.endsWith(".onrender.com") &&
      client.hostname !== "localhost",
    "CLIENT_URL",
  );

  requireSetting(/^pk_live_[A-Za-z0-9_-]{10,}$/.test(config.CLERK_PUBLISHABLE_KEY ?? ""),
    "CLERK_PUBLISHABLE_KEY");
  requireSetting(/^sk_live_[A-Za-z0-9_-]{10,}$/.test(config.CLERK_SECRET_KEY ?? ""),
    "CLERK_SECRET_KEY");
  requireSetting(/^pk_live_[A-Za-z0-9_-]{10,}$/.test(config.PAYMONGO_PUBLIC_KEY ?? ""),
    "PAYMONGO_PUBLIC_KEY");
  requireSetting(/^sk_live_[A-Za-z0-9_-]{10,}$/.test(config.PAYMONGO_SECRET_KEY ?? ""),
    "PAYMONGO_SECRET_KEY");
  requireSetting(
    (config.PAYMONGO_API_BASE_URL ?? "https://api.paymongo.com/v1") === "https://api.paymongo.com/v1",
    "PAYMONGO_API_BASE_URL",
  );
  requireSetting((config.PAYMONGO_WEBHOOK_SECRET?.length ?? 0) >= 16,
    "PAYMONGO_WEBHOOK_SECRET");
  requireSetting(Boolean(config.PHILSMS_API_TOKEN?.trim()), "PHILSMS_API_TOKEN");
  requireSetting(/^[A-Za-z0-9]{1,11}$/.test(config.PHILSMS_SENDER_ID ?? ""),
    "PHILSMS_SENDER_ID");
  requireSetting(
    (config.PHILSMS_API_BASE_URL ?? "https://dashboard.philsms.com/api/v3") === "https://dashboard.philsms.com/api/v3",
    "PHILSMS_API_BASE_URL",
  );
  requireSetting(/^[0-9a-fA-F]{64}$/.test(config.PATIENT_ACCOUNT_PAIRING_SECRET ?? ""),
    "PATIENT_ACCOUNT_PAIRING_SECRET");
  requireSetting((config.JWT_SECRET?.length ?? 0) >= 32, "JWT_SECRET");
  requireSetting(
    (config.BACKUP_ENCRYPTION_KEY?.length ?? 0) >= 32 &&
      config.BACKUP_ENCRYPTION_KEY !== config.JWT_SECRET,
    "BACKUP_ENCRYPTION_KEY",
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    assertProductionEnvironment();
    process.stdout.write("Production configuration passed.\n");
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
