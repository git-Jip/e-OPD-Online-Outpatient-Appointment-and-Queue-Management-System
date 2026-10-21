import { readdir } from "node:fs/promises";
import pg from "pg";
import { assertDefensePreviewEnvironment } from "./assert-defense-preview.js";

const reject = message => { throw new Error(`STAGING_DATABASE_BLOCKED: ${message}`); };

// Staging validates its own configured connection. No credential leaves Render,
// no migration is applied here, and no application worker starts before this check.
export async function checkDefenseDatabase(config, { createClient = options => new pg.Client(options), requiredMigrations } = {}) {
  assertDefensePreviewEnvironment(config);
  const required = requiredMigrations ?? (await readdir(new URL("../prisma/migrations/", import.meta.url), { withFileTypes: true }))
    .filter(entry => entry.isDirectory() && entry.name < "20261021100000_lan_cloud_authority").map(entry => entry.name);
  const client = createClient({ connectionString: config.DATABASE_URL, connectionTimeoutMillis: 15000,
    application_name: "eopd_staging_readiness", options: "-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=3000" });
  let transaction = false;
  try {
    await client.connect();
    if (!client.connection.stream.encrypted || !client.connection.stream.authorized) reject("TLS_NOT_VERIFIED");
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"); transaction = true;
    const identity = (await client.query("SELECT current_database() AS name,current_setting('transaction_read_only') AS readonly")).rows[0];
    if (identity.name !== "postgres" || identity.readonly !== "on") reject("DATABASE_IDENTITY_OR_READONLY");
    const catalog = (await client.query("SELECT to_regclass('public.\"_prisma_migrations\"') IS NOT NULL AS history,to_regclass('public.\"LanScopeFence\"') IS NOT NULL AS fences,to_regclass('public.\"LanFenceDeployment\"') IS NOT NULL AS deployment")).rows[0];
    if (!catalog.history) reject("MIGRATION_HISTORY_MISSING");
    const history = (await client.query('SELECT migration_name,finished_at IS NOT NULL AS finished,rolled_back_at IS NOT NULL AS rolled_back FROM public."_prisma_migrations"')).rows;
    if (history.some(row => !row.finished && !row.rolled_back)) reject("UNFINISHED_MIGRATION");
    const complete = new Set(history.filter(row => row.finished && !row.rolled_back).map(row => row.migration_name));
    const missing = required.filter(name => !complete.has(name));
    if (missing.length) reject(`REQUIRED_MIGRATIONS_MISSING count=${missing.length}`);
    if (catalog.fences && (await client.query('SELECT count(*)::int AS count FROM public."LanScopeFence"')).rows[0].count !== 0) reject("RETAINED_OFFLINE_OWNERSHIP");
    if (catalog.deployment) {
      const state = (await client.query('SELECT count(*)::int AS count,bool_and(id=1 AND NOT maintenance AND "maintenanceToken" IS NULL) AS ready FROM public."LanFenceDeployment"')).rows[0];
      if (state.count !== 1 || state.ready !== true) reject("DEPLOYMENT_MAINTENANCE_OR_MISSING_STATE");
    }
    await client.query("ROLLBACK"); transaction = false;
    return { event: "STAGING_DATABASE_READY", requiredMigrations: required.length, ownershipFences: 0, offlineDisabled: true };
  } catch (error) {
    if (String(error.message).startsWith("STAGING_DATABASE_BLOCKED:")) throw error;
    reject("DATABASE_CHECK_FAILED");
  } finally {
    if (transaction) await client.query("ROLLBACK").catch(() => {});
    await client.end().catch(() => {});
  }
}
