import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const serverRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const baseEnv = {
  SystemRoot: process.env.SystemRoot,
  PATH: process.env.PATH,
  DOTENV_CONFIG_PATH: resolve(serverRoot, "tests/unit/nonexistent.env"),
  DATABASE_URL: "postgresql://test:test@127.0.0.1:5432/eopd",
  JWT_SECRET: "x".repeat(32),
  BACKUP_ENCRYPTION_KEY: "y".repeat(32),
  SUPABASE_AUTH_URL: "https://khqovdlsgzjyfzmuckyy.supabase.co",
  SUPABASE_AUTH_PUBLISHABLE_KEY: "sb_publishable_abcdefghijk",
  SUPABASE_AUTH_SECRET_KEY: "fictional-auth-server-key",
  CLIENT_URL: "https://eopd.example",
};

function checkConfig(overrides) {
  return spawnSync(
    process.execPath,
    ["--input-type=module", "-e", 'import("./src/config/env.js")'],
    {
      cwd: serverRoot,
      env: { ...baseEnv, ...overrides },
      encoding: "utf8",
    },
  );
}

for (const storageConfig of [{}, { STORAGE_DRIVER: "local" }]) {
  const result = checkConfig({ NODE_ENV: "production", ...storageConfig });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /STORAGE_DRIVER/);
}

const productionSupabase = checkConfig({
  NODE_ENV: "production",
  STORAGE_DRIVER: "supabase",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "fictional-server-only-key",
});
assert.equal(productionSupabase.status, 0);

const productionWithoutApplicationSmtp = checkConfig({
  NODE_ENV: "production",
  STORAGE_DRIVER: "supabase",
  SUPABASE_URL: "https://example.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "fictional-server-only-key",
  SMTP_HOST: "",
  SMTP_USER: "",
  SMTP_PASS: "",
  SMTP_FROM: "",
});
assert.equal(productionWithoutApplicationSmtp.status, 0);

const developmentLocal = checkConfig({ NODE_ENV: "development" });
assert.equal(developmentLocal.status, 0);

console.log("Production storage configuration checks passed.");
