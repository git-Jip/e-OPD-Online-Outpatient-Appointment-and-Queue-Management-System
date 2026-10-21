import test from "node:test";
import assert from "node:assert/strict";
import { checkDefenseDatabase } from "../../scripts/check-defense-database.js";

const ref = "cvztirltawmexeaymcht";
const config = {
  EOPD_DEFENSE_PREVIEW: "1", NODE_ENV: "production", STORAGE_DRIVER: "supabase",
  DATABASE_URL: `postgresql://postgres:fictional@db.${ref}.supabase.co:5432/postgres?sslmode=verify-full`,
  SUPABASE_URL: `https://${ref}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: "fictional",
  CLIENT_URL: "https://e-opd-bbhmc.onrender.com", CLERK_PUBLISHABLE_KEY: "pk_test_abcdefghijk", CLERK_SECRET_KEY: "sk_test_abcdefghijk",
  PAYMONGO_PUBLIC_KEY: "pk_test_abcdefghijk", PAYMONGO_SECRET_KEY: "sk_test_abcdefghijk", PAYMONGO_WEBHOOK_SECRET: "fictional-webhook-secret",
  PATIENT_ACCOUNT_PAIRING_SECRET: "a".repeat(64), JWT_SECRET: "b".repeat(32), BACKUP_ENCRYPTION_KEY: "c".repeat(32),
  ...Object.fromEntries(["CLINIC_OUTAGE_PREPARATION", "CLINIC_OUTAGE_CONTROLLER", "CLINIC_OUTAGE_WRITERS", "CLINIC_OUTAGE_QUEUE", "LAN_RUNTIME", "LAN_ACCESS", "LAN_AUTHORITY_CONTROLLER", "LAN_QUEUE"].map(name => [name, "disabled"])),
};

function fixture(overrides = {}) {
  const statements = [];
  let ended = false;
  const client = { connection: { stream: { encrypted: true, authorized: true } },
    async connect() {}, async end() { ended = true; },
    async query(sql) {
      statements.push(sql);
      assert.match(sql, /^(?:SELECT|BEGIN|ROLLBACK)\b/);
      if (sql.includes("current_database")) return { rows: [{ name: "postgres", readonly: "on" }] };
      if (sql.includes("to_regclass")) return { rows: [{ history: true, fences: false, deployment: false, ...overrides.catalog }] };
      if (sql.includes('FROM public."_prisma_migrations"')) return { rows: overrides.history ?? [{ migration_name: "required", finished: true, rolled_back: false }] };
      if (sql.includes('FROM public."LanScopeFence"')) return { rows: [{ count: overrides.fences ?? 0 }] };
      if (sql.includes('FROM public."LanFenceDeployment"')) return { rows: [overrides.deployment ?? { count: 1, ready: true }] };
      return { rows: [] };
    },
  };
  return { client, statements, ended: () => ended, options: { createClient: () => client, requiredMigrations: ["required"] } };
}

test("staging readiness permits the ordinary schema with no offline tables and performs only read-only SQL", async () => {
  const f = fixture();
  assert.equal((await checkDefenseDatabase(config, f.options)).offlineDisabled, true);
  assert.equal(f.statements[0], "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  assert.equal(f.statements.at(-1), "ROLLBACK");
  assert.equal(f.ended(), true);
});
test("staging readiness refuses missing/failed migrations, retained ownership and maintenance", async () => {
  for (const overrides of [{ history: [] }, { history: [{ finished: false, rolled_back: false }] },
    { catalog: { fences: true }, fences: 1 }, { catalog: { deployment: true }, deployment: { count: 1, ready: false } }]) {
    const f = fixture(overrides);
    await assert.rejects(checkDefenseDatabase(config, f.options), /STAGING_DATABASE_BLOCKED/);
    assert.equal(f.statements.at(-1), "ROLLBACK");
    assert.equal(f.ended(), true);
  }
});
test("staging readiness verifies TLS and rejects production before opening a connection", async () => {
  const f = fixture(); f.client.connection.stream.authorized = false;
  await assert.rejects(checkDefenseDatabase(config, f.options), /TLS_NOT_VERIFIED/);
  let opened = false;
  await assert.rejects(checkDefenseDatabase({ ...config, EOPD_RELEASE_TARGET: "production" }, { createClient: () => { opened = true; } }), /configuration rejected/);
  assert.equal(opened, false);
});
