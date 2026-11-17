import fs from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";
import { readHospitalMigrationConfig } from "./lib/hospitalMigrationConfig.js";
import { assertMigrationStagingEnvironment } from "./assert-migration-staging.js";
import { migrationStagingDisabledSettings } from "../src/security/migrationStagingPolicy.js";

export async function prepareMigrationRenderEnvironment(config) {
  const destination = path.join(config.directory, "render-api.env");
  let previous = {};
  try {
    const info = await fs.lstat(destination);
    if (!info.isFile() || info.isSymbolicLink()) throw new Error("The private Render configuration must be an ordinary file.");
    previous = parse(await fs.readFile(destination));
  } catch (error) { if (error.code !== "ENOENT") throw error; }
  const values = {
    NODE_ENV: "production", EOPD_MIGRATION_STAGING: "enabled",
    EOPD_MIGRATION_CLINIC_WRITES: previous.EOPD_MIGRATION_CLINIC_WRITES || "disabled",
    NODE_EXTRA_CA_CERTS: "certs/supabase-root-2021.crt",
    EOPD_APPLICATION_MFA_RELEASE: "enabled", EOPD_APPLICATION_MFA_LOCAL_PROBE: "disabled",
    EOPD_OFFSITE_BACKUP_RELEASE: "disabled", EOPD_HOSPITAL_BACKUP_REMOTE: "disabled",
    CLIENT_URL: previous.CLIENT_URL || "http://localhost:6174",
    DATABASE_URL: config.target.connection.url.toString(),
    STORAGE_DRIVER: "supabase", SUPABASE_URL: config.target.projectUrl,
    SUPABASE_SERVICE_ROLE_KEY: config.target.secretKey, SUPABASE_STORAGE_BUCKET: config.target.bucket,
    SUPABASE_AUTH_URL: config.sourceEnvironment.SUPABASE_AUTH_URL,
    SUPABASE_AUTH_PUBLISHABLE_KEY: config.sourceEnvironment.SUPABASE_AUTH_PUBLISHABLE_KEY,
    // Copied authenticator envelopes require the original MFA key. Staging
    // receives new application keys and no hospital backup decryption key.
    MFA_ENCRYPTION_KEY: config.sourceEnvironment.MFA_ENCRYPTION_KEY,
    JWT_SECRET: previous.JWT_SECRET || randomBytes(32).toString("hex"),
    BACKUP_ENCRYPTION_KEY: previous.BACKUP_ENCRYPTION_KEY || randomBytes(32).toString("hex"),
    PATIENT_ACCOUNT_PAIRING_SECRET: previous.PATIENT_ACCOUNT_PAIRING_SECRET || randomBytes(32).toString("hex"),
    R2_ACCOUNT_ID: config.sourceEnvironment.R2_ACCOUNT_ID,
    R2_ACCESS_KEY_ID: config.sourceEnvironment.R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: config.sourceEnvironment.R2_SECRET_ACCESS_KEY,
    R2_PROFILE_PICTURE_BUCKET: config.sourceEnvironment.R2_PROFILE_PICTURE_BUCKET,
    ...Object.fromEntries(migrationStagingDisabledSettings.map(field => [field, ""])),
  };
  assertMigrationStagingEnvironment(values);
  const serialized = Object.entries(values).map(([key, value]) => key + "=" + JSON.stringify(String(value))).join("\n") + "\n";
  await fs.writeFile(destination, serialized, { mode: 0o600, flush: true });
  return destination;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 3) throw new Error("Usage: npm run migration:render-env -- <private migration.env>");
    const config = await readHospitalMigrationConfig(process.argv[2]);
    const destination = await prepareMigrationRenderEnvironment(config);
    console.log(`Private Render staging environment prepared: ${destination}`);
    console.log("Import this file into the separate migration API only. It contains credentials; do not commit or share it.");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
