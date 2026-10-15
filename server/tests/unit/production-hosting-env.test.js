import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { test } from "node:test";
import { assertProductionEnvironment } from "../../scripts/assert-production.js";

const production = "khqovdlsgzjyfzmuckyy";
const staging = "cvztirltawmexeaymcht";
const base = {
  EOPD_RELEASE_TARGET: "production",
  EOPD_APPLICATION_MFA_RELEASE: "enabled",
  MFA_ENCRYPTION_KEY: "d".repeat(64),
  NODE_ENV: "production",
  STORAGE_DRIVER: "supabase",
  NODE_EXTRA_CA_CERTS: "certs/supabase-root-2021.crt",
  DATABASE_URL: `postgresql://postgres.${production}:fictional@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full`,
  SUPABASE_URL: `https://${production}.supabase.co`,
  SUPABASE_SERVICE_ROLE_KEY: "fictional-server-only-key",
  SUPABASE_STORAGE_BUCKET: "e-opd-medical-requests",
  CLIENT_URL: "https://eopd-bbhmc.com",
  CLERK_PUBLISHABLE_KEY: "pk_live_abcdefghijk",
  CLERK_SECRET_KEY: "sk_live_abcdefghijk",
  PAYMONGO_PUBLIC_KEY: "pk_test_abcdefghijk",
  PAYMONGO_SECRET_KEY: "sk_test_abcdefghijk",
  PAYMONGO_API_BASE_URL: "https://api.paymongo.com/v1",
  PAYMONGO_WEBHOOK_SECRET: "whsec_abcdefghijklmno",
  PHILSMS_API_TOKEN: "fictional-philsms-token",
  PHILSMS_SENDER_ID: "EOPD",
  PHILSMS_API_BASE_URL: "https://dashboard.philsms.com/api/v3",
  PATIENT_ACCOUNT_PAIRING_SECRET: "a".repeat(64),
  JWT_SECRET: "b".repeat(32),
  BACKUP_ENCRYPTION_KEY: "c".repeat(32),
};

test("accepts only the selected production project with live Clerk and test payments", () => {
  assert.doesNotThrow(() => assertProductionEnvironment(base));
  assert.doesNotThrow(() => assertProductionEnvironment({
    ...base,
    DATABASE_URL: `postgresql://postgres:fictional@db.${production}.supabase.co:5432/postgres?sslmode=verify-full&schema=public`,
  }));
  assert.doesNotThrow(() => assertProductionEnvironment({
    ...base,
    PAYMONGO_API_BASE_URL: undefined,
    PHILSMS_API_BASE_URL: undefined,
  }));
});

test("rejects staging, wrong payment mode, incomplete integrations, and unsafe URLs by name", () => {
  for (const [name, value] of [
    ["EOPD_RELEASE_TARGET", "preview"],
    ["EOPD_APPLICATION_MFA_RELEASE", "disabled"],
    ["MFA_ENCRYPTION_KEY", "short"],
    ["EOPD_APPLICATION_MFA_LOCAL_PROBE", "enabled"],
    ["EOPD_APPLICATION_MFA_PROBE_TOKEN", "a".repeat(32)],
    ["NODE_ENV", "development"],
    ["STORAGE_DRIVER", "local"],
    ["NODE_EXTRA_CA_CERTS", ""],
    ["DATABASE_URL", `postgresql://postgres.${staging}:fictional@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full`],
    ["DATABASE_URL", `postgresql://postgres.${production}:fictional@evil.example:5432/postgres?sslmode=verify-full`],
    ["DATABASE_URL", `postgresql://postgres.${production}:fictional@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?sslmode=verify-full`],
    ["DATABASE_URL", `postgresql://postgres.${production}:fictional@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require`],
    ["SUPABASE_URL", `https://${staging}.supabase.co`],
    ["SUPABASE_SERVICE_ROLE_KEY", ""],
    ["SUPABASE_STORAGE_BUCKET", "public-files"],
    ["CLIENT_URL", "https://e-opd-defense-preview.vercel.app"],
    ["CLIENT_URL", "https://opd.example.org"],
    ["CLIENT_URL", "https://www.eopd-bbhmc.com"],
    ["CLIENT_URL", "https://eopd-bbhmc.com.evil.example"],
    ["CLIENT_URL", "https://127.0.0.1"],
    ["CLIENT_URL", "http://eopd-bbhmc.com"],
    ["CLERK_PUBLISHABLE_KEY", "pk_test_abcdefghijk"],
    ["CLERK_SECRET_KEY", "sk_test_abcdefghijk"],
    ["PAYMONGO_PUBLIC_KEY", "pk_live_abcdefghijk"],
    ["PAYMONGO_SECRET_KEY", "sk_live_abcdefghijk"],
    ["PAYMONGO_API_BASE_URL", "http://example.invalid/collect"],
    ["PAYMONGO_API_BASE_URL", ""],
    ["PAYMONGO_API_BASE_URL", "https://evil.example/v1"],
    ["PAYMONGO_API_BASE_URL", "https://api.paymongo.com/other"],
    ["PAYMONGO_WEBHOOK_SECRET", ""],
    ["PHILSMS_API_TOKEN", ""],
    ["PHILSMS_SENDER_ID", "invalid-sender"],
    ["PHILSMS_API_BASE_URL", "http://example.invalid/collect"],
    ["PHILSMS_API_BASE_URL", ""],
    ["PHILSMS_API_BASE_URL", "https://evil.example/api/v3"],
    ["PHILSMS_API_BASE_URL", "https://dashboard.philsms.com/other"],
    ["PATIENT_ACCOUNT_PAIRING_SECRET", "short"],
    ["JWT_SECRET", "short"],
    ["BACKUP_ENCRYPTION_KEY", base.JWT_SECRET],
  ]) {
    assert.throws(
      () => assertProductionEnvironment({ ...base, [name]: value }),
      (error) => error.message === `Production configuration rejected: ${name}.`,
      `${name} must fail without printing its value`,
    );
  }
});

test("the CLI rejects a wrong target without exposing its password", () => {
  const command = spawnSync(process.execPath, [
    fileURLToPath(new URL("../../scripts/assert-production.js", import.meta.url)),
  ], {
    env: {
      ...base,
      DATABASE_URL: `postgresql://postgres.${staging}:private-sentinel@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full`,
    },
    encoding: "utf8",
  });
  assert.equal(command.status, 1);
  assert.equal(command.stderr.trim(), "Production configuration rejected: DATABASE_URL.");
  assert.doesNotMatch(command.stderr, /private-sentinel|cvztirltawmexeaymcht/);
});

test("the authenticator key must be distinct from the application and backup keys", () => {
  for (const keyName of ["JWT_SECRET", "BACKUP_ENCRYPTION_KEY"]) {
    assert.throws(
      () => assertProductionEnvironment({ ...base, [keyName]: base.MFA_ENCRYPTION_KEY }),
      /Production configuration rejected: MFA_ENCRYPTION_KEY\./,
    );
  }
});

test("the Vercel production build rejects test Clerk keys and a preview API", () => {
  const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
  const clientDir = resolve(repoRoot, "client");
  const vite = resolve(clientDir, "node_modules/vite/bin/vite.js");
  for (const [api, key, expected] of [
    ["https://e-opd-production-api.onrender.com/api", "pk_test_abcdefghijk", "VITE_CLERK_PUBLISHABLE_KEY"],
    ["https://e-opd-defense-api.onrender.com/api", "pk_live_abcdefghijk", "VITE_API_URL"],
  ]) {
    const command = spawnSync(process.execPath, [vite, "build"], {
      cwd: clientDir,
      env: {
        ...process.env,
        EOPD_RELEASE_TARGET: "production",
        VITE_APPLICATION_MFA_RELEASE: "enabled",
        VITE_API_URL: api,
        VITE_CLERK_PUBLISHABLE_KEY: key,
        VITE_DPO_EMAIL: "dpo@example.org",
        VITE_DPO_PHONE: "+63212345678",
      },
      encoding: "utf8",
    });
    assert.notEqual(command.status, 0);
    assert.match(command.stderr + command.stdout, new RegExp(expected));
    assert.doesNotMatch(command.stderr + command.stdout, /abcdefghijk/);
  }
});

test("production builds require application MFA and previews keep it closed", () => {
  const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
  const clientDir = resolve(repoRoot, "client");
  const vite = resolve(clientDir, "node_modules/vite/bin/vite.js");
  for (const [hostedEnv, mfaFlag, expected] of [
    [{ EOPD_RELEASE_TARGET: "production" }, "disabled", /VITE_APPLICATION_MFA_RELEASE must be enabled for a production build/],
    [{ VERCEL: "1" }, "enabled", /VITE_APPLICATION_MFA_RELEASE cannot be enabled for a preview build/],
    [{ EOPD_DEFENSE_PREVIEW: "1" }, "enabled", /VITE_APPLICATION_MFA_RELEASE cannot be enabled for a preview build/],
    [{ EOPD_RELEASE_TARGET: "production", VERCEL: "1", VERCEL_ENV: "preview", EOPD_DEFENSE_PREVIEW: "1" }, "enabled", /VITE_APPLICATION_MFA_RELEASE cannot be enabled for a preview build/],
  ]) {
    const command = spawnSync(process.execPath, [vite, "build"], {
      cwd: clientDir,
      env: {
        ...process.env,
        EOPD_RELEASE_TARGET: "",
        EOPD_DEFENSE_PREVIEW: "",
        VERCEL: "",
        VERCEL_ENV: "",
        ...hostedEnv,
        VITE_APPLICATION_MFA_RELEASE: mfaFlag,
        VITE_API_URL: "https://e-opd-production-api.onrender.com/api",
        VITE_CLERK_PUBLISHABLE_KEY: hostedEnv.EOPD_RELEASE_TARGET === "production"
          ? "pk_live_abcdefghijk"
          : "pk_test_abcdefghijk",
        VITE_DPO_EMAIL: "dpo@example.org",
        VITE_DPO_PHONE: "+63212345678",
      },
      encoding: "utf8",
    });
    assert.notEqual(command.status, 0);
    assert.match(command.stderr + command.stdout, expected);
    assert.doesNotMatch(command.stderr + command.stdout, /abcdefghijk/);
  }
});

test("the actual Vercel production context accepts the reviewed MFA build", () => {
  const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
  const clientDir = resolve(repoRoot, "client");
  const vite = resolve(clientDir, "node_modules/vite/bin/vite.js");
  const command = spawnSync(process.execPath, [vite, "build"], {
    cwd: clientDir,
    env: {
      ...process.env,
      EOPD_RELEASE_TARGET: "production",
      EOPD_DEFENSE_PREVIEW: "",
      VERCEL: "1",
      VERCEL_ENV: "production",
      VITE_APPLICATION_MFA_RELEASE: "enabled",
      VITE_API_URL: "https://e-opd-production-api.onrender.com/api",
      VITE_CLERK_PUBLISHABLE_KEY: "pk_live_abcdefghijk",
      VITE_DPO_EMAIL: "dpo@example.org",
      VITE_DPO_PHONE: "+63212345678",
    },
    encoding: "utf8",
  });
  assert.equal(command.status, 0, command.stderr.replaceAll("abcdefghijk", "[redacted]"));
});

test("production builds reject missing hospital DPO contact", () => {
  const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
  const clientDir = resolve(repoRoot, "client");
  const vite = resolve(clientDir, "node_modules/vite/bin/vite.js");
  for (const [field, value] of [
    ["VITE_DPO_EMAIL", ""],
    ["VITE_DPO_EMAIL", "not-an-email"],
    ["VITE_DPO_PHONE", ""],
    ["VITE_DPO_PHONE", "123"],
  ]) {
    const command = spawnSync(process.execPath, [vite, "build"], {
      cwd: clientDir,
      env: {
        ...process.env,
        EOPD_RELEASE_TARGET: "production",
        VITE_APPLICATION_MFA_RELEASE: "enabled",
        VITE_API_URL: "https://e-opd-production-api.onrender.com/api",
        VITE_CLERK_PUBLISHABLE_KEY: "pk_live_abcdefghijk",
        VITE_DPO_EMAIL: "dpo@example.org",
        VITE_DPO_PHONE: "+63212345678",
        [field]: value,
      },
      encoding: "utf8",
    });
    assert.notEqual(command.status, 0);
    assert.match(command.stderr + command.stdout, new RegExp(field));
  }
});
