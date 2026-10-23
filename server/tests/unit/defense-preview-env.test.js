import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { assertDefensePreviewEnvironment } from "../../scripts/assert-defense-preview.js";

const staging = "cvztirltawmexeaymcht";
const base = {
  EOPD_DEFENSE_PREVIEW: "1",
  NODE_ENV: "production",
  STORAGE_DRIVER: "supabase",
  DATABASE_URL: `postgresql://postgres.${staging}:fictional@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full`,
  SUPABASE_URL: `https://${staging}.supabase.co`,
  SUPABASE_SERVICE_ROLE_KEY: "fictional-server-only-key",
  CLIENT_URL: "https://e-opd-bbhmc.onrender.com",
  SUPABASE_AUTH_URL: "https://hfrwxakipwfvicwwqnit.supabase.co",
  SUPABASE_AUTH_PUBLISHABLE_KEY: "sb_publishable_abcdefghijk",
  SUPABASE_AUTH_SECRET_KEY: "sb_secret_abcdefghijk",
  PAYMONGO_PUBLIC_KEY: "pk_test_abcdefghijk",
  PAYMONGO_SECRET_KEY: "sk_test_abcdefghijk",
  PAYMONGO_WEBHOOK_SECRET: "whsec_abcdefghijklmno",
  PATIENT_ACCOUNT_PAIRING_SECRET: "a".repeat(64),
  JWT_SECRET: "b".repeat(32),
  BACKUP_ENCRYPTION_KEY: "c".repeat(32),
};

assert.doesNotThrow(() => assertDefensePreviewEnvironment(base));
assert.doesNotThrow(() => assertDefensePreviewEnvironment({
  ...base,
  DATABASE_URL: `postgresql://postgres:fictional@db.${staging}.supabase.co:5432/postgres?sslmode=verify-full&schema=public`,
}));

for (const [name, value] of [
  ["EOPD_DEFENSE_PREVIEW", ""],
  ["EOPD_RELEASE_TARGET", "production"],
  ["EOPD_APPLICATION_MFA_RELEASE", "enabled"],
  ["EOPD_APPLICATION_MFA_LOCAL_PROBE", "enabled"],
  ["EOPD_APPLICATION_MFA_PROBE_TOKEN", "fictional-token"],
  ["NODE_ENV", "development"],
  ["STORAGE_DRIVER", "local"],
  ["DATABASE_URL", "postgresql://postgres.khqovdlsgzjyfzmuckyy:secret@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full"],
  ["DATABASE_URL", `postgresql://postgres.${staging}:secret@evil.example:5432/postgres?sslmode=verify-full`],
  ["DATABASE_URL", `postgresql://postgres.%ZZ:secret@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full`],
  ["DATABASE_URL", `postgresql://postgres.${staging}:secret@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require`],
  ["DATABASE_URL", `postgresql://postgres.${staging}:secret@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full&host=evil.example`],
  ["SUPABASE_URL", "https://khqovdlsgzjyfzmuckyy.supabase.co"],
  ["SUPABASE_URL", `http://${staging}.supabase.co`],
  ["CLIENT_URL", "http://localhost:5173"],
  ["CLIENT_URL", "https://e-opd-bbhmc.onrender.com/other"],
  ["CLIENT_URL", "https://e-opd-bbhmc-demo.onrender.com"],
  ["CLIENT_URL", "https://e-opd-bbhmc-defense-web.onrender.com"],
  ["CLIENT_URL", "https://eopd-bbhmc.com"],
  ["CLIENT_URL", "https://e-opd-defense.vercel.app"],
  ["SUPABASE_AUTH_URL", "http://wrong.supabase.co"],
  ["SUPABASE_AUTH_PUBLISHABLE_KEY", "invalid"],
  ["SUPABASE_AUTH_SECRET_KEY", ""],
  ["PAYMONGO_PUBLIC_KEY", "pk_live_abcdefghijk"],
  ["PAYMONGO_SECRET_KEY", "sk_live_abcdefghijk"],
  ["PAYMONGO_WEBHOOK_SECRET", ""],
  ["PATIENT_ACCOUNT_PAIRING_SECRET", "bad"],
  ["JWT_SECRET", "short"],
  ["BACKUP_ENCRYPTION_KEY", "short"],
]) {
  assert.throws(
    () => assertDefensePreviewEnvironment({ ...base, [name]: value }),
    (error) => error.message === `Defense preview configuration rejected: ${name}.`,
    `${name} must fail without printing its value`,
  );
}

const command = spawnSync(process.execPath, [
  fileURLToPath(new URL("../../scripts/assert-defense-preview.js", import.meta.url)),
], {
  env: {
    ...base,
    DATABASE_URL: "postgresql://postgres.khqovdlsgzjyfzmuckyy:secret@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=verify-full",
  },
  encoding: "utf8",
});
assert.equal(command.status, 1);
assert.equal(command.stderr.trim(), "Defense preview configuration rejected: DATABASE_URL.");
assert.doesNotMatch(command.stderr, /secret|khqovdlsgzjyfzmuckyy/);

const acceptedCommand = spawnSync(process.execPath, [
  fileURLToPath(new URL("../../scripts/assert-defense-preview.js", import.meta.url)),
], { env: base, encoding: "utf8" });
assert.equal(acceptedCommand.status, 0);
assert.equal(acceptedCommand.stdout.trim(), "Defense preview configuration passed.");

console.log("Defense preview environment checks passed.");
