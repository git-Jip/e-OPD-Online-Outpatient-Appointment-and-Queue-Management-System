import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { parse } from "dotenv";
import { assertMigrationStagingEnvironment, isMigrationStagingChecksumValid } from "../../scripts/assert-migration-staging.js";
import { assertProductionEnvironment } from "../../scripts/assert-production.js";
import { migrationStagingDisabledSettings, migrationStagingMiddleware, createMigrationStagingMiddleware, isMigrationStagingRequestAllowed } from "../../src/security/migrationStagingPolicy.js";
import { prepareMigrationRenderEnvironment } from "../../scripts/prepare-migration-render-env.js";

const reference = "qvpucgnkstqnomfopqwm";
const base = {
  NODE_ENV: "production", EOPD_MIGRATION_STAGING: "enabled", EOPD_APPLICATION_MFA_RELEASE: "enabled",
  NODE_EXTRA_CA_CERTS: "certs/supabase-root-2021.crt", STORAGE_DRIVER: "supabase",
  SUPABASE_URL: `https://${reference}.supabase.co`, SUPABASE_STORAGE_BUCKET: "e-opd-migration-test",
  DATABASE_URL: `postgresql://postgres.${reference}:fictional@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full`,
  SUPABASE_SERVICE_ROLE_KEY: "sb_secret_fictional-key",
  SUPABASE_AUTH_URL: "https://khqovdlsgzjyfzmuckyy.supabase.co",
  SUPABASE_AUTH_PUBLISHABLE_KEY: "sb_publishable_fictional-key", CLIENT_URL: "http://localhost:6174",
  MFA_ENCRYPTION_KEY: "a".repeat(64), JWT_SECRET: "b".repeat(64), BACKUP_ENCRYPTION_KEY: "c".repeat(64),
  R2_ACCOUNT_ID: "d".repeat(32), R2_ACCESS_KEY_ID: "fictional", R2_SECRET_ACCESS_KEY: "fictional", R2_PROFILE_PICTURE_BUCKET: "fixture-doctors",
};

test("the staging security migration must match its saved checksum across Windows and Linux line endings", () => {
  const sql = "ALTER TABLE example ENABLE ROW LEVEL SECURITY;\n";
  for (const saved of [sql, sql.replaceAll("\n", "\r\n")]) {
    const checksum = createHash("sha256").update(saved).digest("hex");
    assert(isMigrationStagingChecksumValid(checksum, sql));
    assert(isMigrationStagingChecksumValid(checksum, sql.replaceAll("\n", "\r\n")));
    assert(!isMigrationStagingChecksumValid(checksum, sql.replace("ENABLE", "DISABLE")));
  }
});

test("staging accepts only the copied test project and retains MFA without production write credentials", () => {
  assert.doesNotThrow(() => assertMigrationStagingEnvironment(base));
  assert.doesNotThrow(() => assertMigrationStagingEnvironment({ ...base, EOPD_MIGRATION_CLINIC_WRITES: "enabled" }));
  assert.throws(() => assertProductionEnvironment(base));
  for (const [field, value] of [
    ...migrationStagingDisabledSettings.map(field => [field, "private-sentinel"]),
    ["DATABASE_URL", base.DATABASE_URL.replace(reference, "khqovdlsgzjyfzmuckyy")],
    ["DATABASE_URL", base.DATABASE_URL.replace(":5432/", ":6543/")],
    ["DATABASE_URL", base.DATABASE_URL.replace("verify-full", "require")],
    ["DATABASE_URL", base.DATABASE_URL + "&sslmode=disable"],
    ["DATABASE_URL", "postgresql://test:fictional@localhost:5433/hospital"],
    ["SUPABASE_URL", "https://khqovdlsgzjyfzmuckyy.supabase.co"],
    ["SUPABASE_STORAGE_BUCKET", "e-opd-medical-requests"],
    ["SUPABASE_AUTH_URL", `https://${reference}.supabase.co`],
    ["CLIENT_URL", "https://eopd-bbhmc.com"],
    ["EOPD_MIGRATION_STAGING", "disabled"], ["EOPD_APPLICATION_MFA_RELEASE", "disabled"],
    ["EOPD_APPLICATION_MFA_LOCAL_PROBE", "enabled"], ["EOPD_OFFSITE_BACKUP_RELEASE", "enabled"],
    ["EOPD_HOSPITAL_BACKUP_REMOTE", "enabled"], ["MFA_ENCRYPTION_KEY", "invalid"],
    ["EOPD_MIGRATION_CLINIC_WRITES", "invalid"],
    ["MFA_ENCRYPTION_KEY", base.JWT_SECRET],
  ]) {
    assert.throws(() => assertMigrationStagingEnvironment({ ...base, [field]: value }),
      error => error.message === `Migration staging configuration rejected: ${field}.`, field);
  }
});

test("staging can omit Auth admin credentials without weakening ordinary production validation", () => {
  const cwd = fileURLToPath(new URL("../../", import.meta.url));
  for (const enabled of [true, false]) {
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", 'await import("./src/config/env.js")'], {
      cwd, encoding: "utf8", env: {
        ...process.env, ...base, DOTENV_CONFIG_PATH: "tests/unit/nonexistent.env",
        ...Object.fromEntries(migrationStagingDisabledSettings.map(field => [field, ""])),
        ...(enabled ? {} : { EOPD_MIGRATION_STAGING: "disabled", SUPABASE_AUTH_SECRET_KEY: "" }),
      },
    });
    assert.equal(result.status === 0, enabled, "Only staging allows the missing Auth admin key.");
  }
});

test("the ordinary API entry point refuses staging before running clinic or cleanup jobs", () => {
  const result = spawnSync(process.execPath, ["--import", "tsx", "src/server.js"], {
    cwd: fileURLToPath(new URL("../../", import.meta.url)), encoding: "utf8", timeout: 20000,
    env: { ...process.env, ...base, DOTENV_CONFIG_PATH: "tests/unit/nonexistent.env",
      ...Object.fromEntries(migrationStagingDisabledSettings.map(field => [field, ""])),
    },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /ordinary startup jobs are prohibited/);
});

test("the private Render export preserves authenticator access and excludes production integration secrets", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-render-env-"));
  const config = { directory, target: {
    connection: { url: new URL(base.DATABASE_URL) }, projectUrl: base.SUPABASE_URL,
    secretKey: base.SUPABASE_SERVICE_ROLE_KEY, bucket: base.SUPABASE_STORAGE_BUCKET,
  }, sourceEnvironment: { ...base, SUPABASE_AUTH_SECRET_KEY: "production-auth-private-sentinel",
    B2_APPLICATION_KEY: "production-backup-private-sentinel", PAYMONGO_SECRET_KEY: "production-payment-private-sentinel",
  } };
  try {
    const destination = await prepareMigrationRenderEnvironment(config);
    const original = parse(await fs.readFile(destination));
    assert.equal(original.MFA_ENCRYPTION_KEY, base.MFA_ENCRYPTION_KEY);
    assert.equal(original.EOPD_MIGRATION_CLINIC_WRITES, "disabled");
    assert.notEqual(original.BACKUP_ENCRYPTION_KEY, base.BACKUP_ENCRYPTION_KEY);
    for (const field of migrationStagingDisabledSettings) assert.equal(original[field], "", field);
    assert.doesNotMatch(await fs.readFile(destination, "utf8"), /private-sentinel/);
    await prepareMigrationRenderEnvironment(config);
    const repeated = parse(await fs.readFile(destination));
    assert.equal(repeated.JWT_SECRET, original.JWT_SECRET);
    assert.equal(repeated.BACKUP_ENCRYPTION_KEY, original.BACKUP_ENCRYPTION_KEY);
    await fs.writeFile(destination, (await fs.readFile(destination, "utf8")).replace(
      'EOPD_MIGRATION_CLINIC_WRITES="disabled"', 'EOPD_MIGRATION_CLINIC_WRITES="enabled"'));
    await prepareMigrationRenderEnvironment(config);
    assert.equal(parse(await fs.readFile(destination)).EOPD_MIGRATION_CLINIC_WRITES, "enabled");
  } finally {
    await fs.unlink(path.join(directory, "render-api.env")).catch(error => { if (error.code !== "ENOENT") throw error; });
    await fs.rmdir(directory);
  }
});

test("clinic testing cannot be enabled on the ordinary production configuration", () => {
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", 'await import("./src/config/env.js")'], {
    cwd: fileURLToPath(new URL("../../", import.meta.url)), encoding: "utf8",
    env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, ...base,
      DOTENV_CONFIG_PATH: "tests/unit/nonexistent.env", SUPABASE_AUTH_SECRET_KEY: "fixture-auth-admin-key",
      EOPD_MIGRATION_STAGING: "disabled", EOPD_MIGRATION_CLINIC_WRITES: "enabled" },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /EOPD_MIGRATION_CLINIC_WRITES/);
});

test("clinic writes require an explicit staging opt-in and never enable identity, provider, photo or recovery operations", () => {
  const id = "12345678-1234-1234-1234-123456789abc";
  const config = { ...base, EOPD_MIGRATION_CLINIC_WRITES: "enabled" };
  for (const [method, path] of [
    ["POST", "/api/patient/appointments"], ["PATCH", `/api/patient/appointments/${id}/cancel`],
    ["POST", "/api/patient/feedback"], ["POST", "/api/patient/feedback/dismiss"],
    ["POST", "/api/doctor/schedules"], ["PUT", `/api/doctor/schedules/${id}`],
    ["PATCH", `/api/doctor/queues/${id}/status`], ["PATCH", `/api/doctor/appointments/${id}/diagnosis`],
    ["POST", `/api/doctor/appointments/${id}/payment`], ["PATCH", `/api/admin/feedback/${id}`],
    ["POST", "/api/patient/medical-requests"], ["POST", `/api/doctor/certificates/${id}/finalize`],
  ]) {
    const request = { method, path };
    assert.equal(isMigrationStagingRequestAllowed(request, base), false, `${method} ${path} defaults to blocked`);
    assert.equal(isMigrationStagingRequestAllowed(request, config), true, `${method} ${path} can reach ordinary authorization`);
    assert.equal(isMigrationStagingRequestAllowed(request, { ...config, EOPD_MIGRATION_STAGING: "disabled" }), false);
  }
  for (const [method, path, body] of [
    ["POST", "/api/auth/supabase/sync", { mode: "sign-up" }],
    ["POST", "/api/auth/mfa/enroll"], ["POST", "/api/auth/mfa/recover"],
    ["POST", "/api/auth/personnel/setup-password"], ["POST", "/api/admin/users"],
    ["PUT", "/api/doctor/profile/picture"], ["DELETE", "/api/doctor/profile/picture"],
    ["POST", "/api/staff/walk-ins"], ["POST", "/api/doctor/walk-ins"],
    ["POST", `/api/patient/payments/${id}/paymongo-checkout`],
    ["POST", `/api/doctor/payments/${id}/qr`], ["POST", "/api/webhooks/paymongo"],
    ["POST", "/api/pwa/actions"], ["POST", "/api/admin/backups/hospital"],
    ["POST", `/api/admin/backups/hospital/${id}/restore`],
    ["POST", "/api/patient/appointments/extra"],
  ]) assert.equal(isMigrationStagingRequestAllowed({ method, path, body }, config), false, `${method} ${path}`);
  for (const field of migrationStagingDisabledSettings) {
    assert.throws(() => assertMigrationStagingEnvironment({ ...config, [field]: "private-sentinel" }));
  }
});

test("clinic testing allows only a validated cash-onsite choice without patient-reported collection", () => {
  const path = "/api/patient/payments/12345678-1234-1234-1234-123456789abc/pay";
  const config = { ...base, EOPD_MIGRATION_CLINIC_WRITES: "enabled" };
  for (const amountPaid of [0, "0"]) {
    const request = { method: "PATCH", path, body: { method: "CASH", amountPaid,
      paymentProvider: "", externalReference: "" } };
    assert.equal(isMigrationStagingRequestAllowed(request, config), true);
    assert.equal(isMigrationStagingRequestAllowed(request, base), false);
    assert.equal(isMigrationStagingRequestAllowed(request, { ...config, EOPD_MIGRATION_STAGING: "disabled" }), false);
    assert.equal(isMigrationStagingRequestAllowed({ ...request, path: path.toUpperCase() + "/" }, config), true);
    assert.equal(isMigrationStagingRequestAllowed({ ...request, method: "POST" }, config), false);
    assert.equal(isMigrationStagingRequestAllowed({ ...request, path: path + "/extra" }, config), false);
  }
  for (const body of [
    undefined, null, {}, { method: "CASH" },
    { method: "CASH", amountPaid: 200 }, { method: "CASH", amountPaid: -1 },
    { method: "CASH", amountPaid: "invalid" }, { method: "CASH", amountPaid: 0, paymentProvider: 123 },
    ...["ONLINE", "CARD", "E_WALLET"].flatMap(method => [0, 200].map(amountPaid => ({ method, amountPaid }))),
  ]) assert.equal(isMigrationStagingRequestAllowed({ method: "PATCH", path, body }, config), false, JSON.stringify(body));
});

test("enabled clinic requests still reach authentication while disabled integration requests stop at the boundary", async () => {
  const app = express();
  app.use(express.json());
  app.use(createMigrationStagingMiddleware({ ...base, EOPD_MIGRATION_CLINIC_WRITES: "enabled" }));
  let protectedRequests = 0;
  app.use((_req, res) => { protectedRequests++; res.status(401).json({ message: "Authentication is required." }); });
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(origin + "/api/patient/appointments", { method: "POST" })).status, 401);
    assert.equal((await fetch(origin + "/api/patient/payments/12345678-1234-1234-1234-123456789abc/pay", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ method: "CASH", amountPaid: 0 }),
    })).status, 401);
    const blocked = await fetch(origin + "/api/webhooks/paymongo", { method: "POST" });
    assert.equal(blocked.status, 403);
    assert.equal((await blocked.json()).details.code, "MIGRATION_STAGING_ACTION_DISABLED");
    assert.equal(protectedRequests, 2);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test("the staging HTTP boundary preserves sign-in and MFA while blocking all business and provider writes", async () => {
  const app = express();
  app.use(express.json());
  app.use(migrationStagingMiddleware);
  app.use((_req, res) => res.json({ reachedApplication: true }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const [method, path, body, expected] of [
      ["GET", "/api/health", null, 200], ["GET", "/api/patient/appointments", null, 200],
      ["POST", "/api/auth/password-login", {}, 200], ["POST", "/api/auth/supabase/sync", { mode: "sign-in" }, 200],
      ["POST", "/api/auth/supabase/sync", { mode: "sign-up" }, 403],
      ["POST", "/api/auth/mfa/verify", {}, 200], ["POST", "/api/auth/session/revoke", {}, 200],
      ["POST", "/api/auth/mfa/enroll", {}, 403], ["POST", "/api/auth/mfa/recover", {}, 403],
      ["POST", "/api/auth/personnel/setup-password", {}, 403],
      ["PATCH", "/api/doctor/profile", {}, 403], ["POST", "/api/patient/appointments", {}, 403],
      ["PATCH", "/api/patient/payments/12345678-1234-1234-1234-123456789abc/pay", { method: "CASH", amountPaid: 0 }, 403],
      ["POST", "/api/staff/payments", {}, 403], ["POST", "/api/webhooks/paymongo", {}, 403],
      ["POST", "/api/pwa/actions", {}, 403], ["DELETE", "/api/admin/users/fixture", null, 403],
    ]) {
      const response = await fetch(origin + path, { method,
        ...(body ? { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } } : {}),
      });
      assert.equal(response.status, expected, `${method} ${path}`);
      if (expected === 403) assert.equal((await response.json()).details.code, "MIGRATION_STAGING_READ_ONLY");
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
});
