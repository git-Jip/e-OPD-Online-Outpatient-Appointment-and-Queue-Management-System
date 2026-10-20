import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, mkdtemp, writeFile, unlink, rmdir } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { parse } from "dotenv";
import pg from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../../src/generated/prisma/client.ts";

export const authorityMigration = "20261019010000_offline_device_authority";
export const captureMigration = "20261019020000_offline_capture_staging";
export const preparationMigration = "20261019030000_offline_preparation_proofs";
export const applicationMigration = "20261019040000_offline_application_work";
export const diagnosisNotesMigration = "20261020010000_offline_history_diagnosis_notes";
export const bestEffortStorageMigration = "20261021010000_offline_best_effort_storage";
export const abandonedClaimMigration = "20261021020000_offline_abandoned_queue_claim";
const serverRoot = new URL("../../../", import.meta.url);
const migrationsRoot = new URL("prisma/migrations/", serverRoot);
const execute = promisify(execFile);
const baselineCommit = "128d8ec51fb7ef3f4b0d60c32fecfd7fa56b2f75";

async function dropIsolatedDatabase(admin, name) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const active = (await admin.query("SELECT count(*)::int AS total FROM pg_stat_activity WHERE datname = $1", [name])).rows[0].total;
    if (active === 0) {
      try {
        await admin.query(`DROP DATABASE "${name}"`);
        return;
      } catch (error) {
        if (error.code !== "55006") throw error;
      }
    }
    await delay(250);
  }
  throw new Error("Isolated test database still has active connections after cleanup.");
}

async function previousSchemaSql(databaseUrl) {
  // Test this additive upgrade against the exact pre-feature schema. Replaying
  // old migrations is separate: an old enum addition/use requires two commits.
  const directory = await mkdtemp(join(tmpdir(), "eopd_offline_baseline_"));
  const schemaPath = join(directory, "schema.prisma");
  try {
    const baseline = await execute("git", ["show", `${baselineCommit}:server/prisma/schema.prisma`], {
      cwd: fileURLToPath(serverRoot), maxBuffer: 4 * 1024 * 1024,
    });
    assert.ok(!baseline.stdout.includes("model OfflineDevice"), "The pinned baseline must predate offline authority.");
    await writeFile(schemaPath, baseline.stdout);
    const generated = await execute(process.execPath, [
      fileURLToPath(new URL("node_modules/prisma/build/index.js", serverRoot)),
      "migrate", "diff", "--from-empty", "--to-schema", schemaPath, "--script",
    ], { cwd: fileURLToPath(serverRoot), env: { ...process.env, DATABASE_URL: databaseUrl }, maxBuffer: 4 * 1024 * 1024 });
    return generated.stdout;
  } finally {
    await unlink(schemaPath).catch((error) => { if (error.code !== "ENOENT") throw error; });
    await rmdir(directory);
  }
}

export async function withOfflineTestDatabase(run, { applyAuthority = true, applyCapture = false, applyPreparation = false,
  applyApplication = false, applyDiagnosisNotes = false, applyAbandonedClaim = false } = {}) {
  assert.ok(!applyCapture || applyAuthority, "Capture staging depends on authority tables.");
  assert.ok(!applyPreparation || (applyAuthority && applyCapture), "Preparation tests include both previous offline stages.");
  assert.ok(!applyApplication || applyPreparation, "Application tests require prepared authority.");
  assert.ok(!applyDiagnosisNotes || applyApplication, "Doctor history notes require application work.");
  assert.ok(!applyAbandonedClaim || applyPreparation, "Queue abandonment requires prepared authority.");
  const config = parse(await readFile(new URL(".env", serverRoot), "utf8").catch(() => ""));
  const sourceUrl = new URL(process.env.DATABASE_URL || config.DATABASE_URL);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(sourceUrl.hostname), "Only local PostgreSQL is allowed.");
  const marker = randomUUID();
  const name = `eopd_offline_test_${marker.replaceAll("-", "")}`;
  assert.match(name, /^eopd_offline_test_[0-9a-f]{32}$/);
  assert.notEqual(sourceUrl.pathname.slice(1), name);
  const admin = new pg.Client({ connectionString: sourceUrl.toString(), connectionTimeoutMillis: 5000 });
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(admin.host), "Resolved PostgreSQL host must also be local.");
  let created = false;
  let sql;
  let database;
  let fixtureError;
  try {
    await admin.connect();
    await admin.query(`CREATE DATABASE "${name}"`); // Generated, validated identifier only.
    created = true;
    const isolatedUrl = new URL(sourceUrl);
    isolatedUrl.pathname = `/${name}`;
    isolatedUrl.searchParams.delete("schema");
    sql = new pg.Client({ connectionString: isolatedUrl.toString() });
    await sql.connect();
    // Exercise SQL checks in a different session zone from the Prisma adapter.
    await sql.query("SET TIME ZONE 'Pacific/Honolulu'");
    assert.equal((await sql.query("SELECT current_database() AS name")).rows[0].name, name);
    await sql.query('CREATE SCHEMA "_offline_test_control"');
    await sql.query('CREATE TABLE "_offline_test_control"."marker" (id uuid PRIMARY KEY)');
    await sql.query('INSERT INTO "_offline_test_control"."marker" VALUES ($1)', [marker]);
    await sql.query(await previousSchemaSql(isolatedUrl.toString()));
    const migrationSql = await readFile(new URL(`${authorityMigration}/migration.sql`, migrationsRoot), "utf8");
    const rollbackSql = await readFile(new URL(`${authorityMigration}/rollback.sql`, migrationsRoot), "utf8");
    const captureMigrationSql = await readFile(new URL(`${captureMigration}/migration.sql`, migrationsRoot), "utf8");
    const captureRollbackSql = await readFile(new URL(`${captureMigration}/rollback.sql`, migrationsRoot), "utf8");
    const preparationMigrationSql = await readFile(new URL(`${preparationMigration}/migration.sql`, migrationsRoot), "utf8");
    const preparationRollbackSql = await readFile(new URL(`${preparationMigration}/rollback.sql`, migrationsRoot), "utf8");
    const applicationMigrationSql = await readFile(new URL(`${applicationMigration}/migration.sql`, migrationsRoot), "utf8");
    const applicationRollbackSql = await readFile(new URL(`${applicationMigration}/rollback.sql`, migrationsRoot), "utf8");
    const diagnosisNotesMigrationSql = await readFile(new URL(`${diagnosisNotesMigration}/migration.sql`, migrationsRoot), "utf8");
    const diagnosisNotesRollbackSql = await readFile(new URL(`${diagnosisNotesMigration}/rollback.sql`, migrationsRoot), "utf8");
    const bestEffortStorageMigrationSql = await readFile(new URL(`${bestEffortStorageMigration}/migration.sql`, migrationsRoot), "utf8");
    const abandonedClaimMigrationSql = await readFile(new URL(`${abandonedClaimMigration}/migration.sql`, migrationsRoot), "utf8");
    if (applyAuthority) await sql.query(migrationSql);
    if (applyCapture) await sql.query(captureMigrationSql);
    if (applyPreparation) await sql.query(preparationMigrationSql);
    if (applyApplication) await sql.query(applicationMigrationSql);
    if (applyDiagnosisNotes) await sql.query(diagnosisNotesMigrationSql);
    if (applyPreparation) await sql.query(bestEffortStorageMigrationSql);
    if (applyAbandonedClaim) await sql.query(abandonedClaimMigrationSql);
    database = new PrismaClient({ adapter: new PrismaPg({
      connectionString: isolatedUrl.toString(), options: "-c timezone=Asia/Manila",
    }) });
    console.log(`Isolated PostgreSQL: ${sourceUrl.hostname}:${sourceUrl.port || "5432"}/${name}`);
    try { await run({ database, sql, migrationSql, rollbackSql, captureMigrationSql, preparationMigrationSql,
      applicationMigrationSql, diagnosisNotesMigrationSql, async verifySchema({ includePreparation = applyPreparation,
        includeApplication = applyApplication, includeDiagnosisNotes = applyDiagnosisNotes,
        includeBestEffortStorage = applyPreparation, includeAbandonedClaim = applyAbandonedClaim } = {}) {
      // Earlier migration suites compare their own stage, without pretending
      // that a later migration has already been installed.
      const directory = await mkdtemp(join(tmpdir(), "eopd_offline_expected_"));
      const schemaPath = join(directory, "schema.prisma");
      let schema = await readFile(new URL("prisma/schema.prisma", serverRoot), "utf8");
      if (!includePreparation) schema = schema.replace(/^model (OfflineAuthorityChallenge|OfflineGrantActivation) \{[\s\S]*?^\}\r?\n/gm, "")
        .replace(/^\s*offlineAuthorityChallenges OfflineAuthorityChallenge\[\].*\r?\n/gm, "")
        .replace(/^\s*activation\s+OfflineGrantActivation\?.*\r?\n/gm, "");
      if (!includeApplication) schema = schema.replace(/^model OfflineApplicationWork \{[\s\S]*?^\}\r?\n/gm, "")
        .replace(/^\s*application(Roots|Targets)\s+OfflineApplicationWork\[\].*\r?\n/gm, "");
      if (!includeDiagnosisNotes) schema = schema.replace(/^model OfflineHistoryDiagnosisNote \{[\s\S]*?^\}\r?\n/gm, "")
        .replace(/^\s*offlineHistoryDiagnosisNotes\s+OfflineHistoryDiagnosisNote\[\].*\r?\n/gm, "")
        .replace(/^\s*diagnosisNotes\s+OfflineHistoryDiagnosisNote\[\].*\r?\n/gm, "");
      if (!includeBestEffortStorage) schema = schema.replace(/^\s*persistenceVerified\s+Boolean.*\r?\n/gm, "");
      if (!includeAbandonedClaim) schema = schema.replace(/^\s*ABANDONED\r?\n/gm, "");
      await writeFile(schemaPath, schema);
      try { await execute(process.execPath, [
        fileURLToPath(new URL("node_modules/prisma/build/index.js", serverRoot)),
        "migrate", "diff", "--from-config-datasource", "--to-schema", schemaPath, "--exit-code",
      ], { cwd: fileURLToPath(serverRoot), env: { ...process.env, DATABASE_URL: isolatedUrl.toString() }, maxBuffer: 4 * 1024 * 1024 }); }
      finally { await unlink(schemaPath); await rmdir(directory); }
    }, async rollback() {
      try { await sql.query(rollbackSql); }
      catch (error) { await sql.query("ROLLBACK"); throw error; }
    }, async rollbackCapture() {
      try { await sql.query(captureRollbackSql); }
      catch (error) { await sql.query("ROLLBACK"); throw error; }
    }, async rollbackPreparation() {
      try { await sql.query(preparationRollbackSql); }
      catch (error) { await sql.query("ROLLBACK"); throw error; }
    }, async rollbackApplication() {
      try { await sql.query(applicationRollbackSql); }
      catch (error) { await sql.query("ROLLBACK"); throw error; }
    }, async rollbackDiagnosisNotes() {
      try { await sql.query(diagnosisNotesRollbackSql); }
      catch (error) { await sql.query("ROLLBACK"); throw error; }
    } }); }
    catch (error) {
      // Print the failing assertion location before cleanup can obscure it.
      console.error("Offline fixture callback failed", error.name, error.code ?? "",
        error.stack?.split("\n").slice(1, 5).join("\n") ?? "");
      throw error;
    }
  } catch (error) {
    fixtureError = error;
  } finally {
    let cleanupError;
    const cleanup = async (action) => {
      try { await action(); }
      catch (error) {
        cleanupError ??= error;
        console.error("Offline fixture cleanup failed", error.name, error.code ?? "",
          error.stack?.split("\n").slice(1, 5).join("\n") ?? "");
      }
    };
    await cleanup(async () => database?.$disconnect());
    let verified = false;
    if (sql) {
      await cleanup(async () => {
        await sql.query("ROLLBACK");
        assert.equal((await sql.query('SELECT id FROM "_offline_test_control"."marker"')).rows[0]?.id, marker);
        assert.equal((await sql.query("SELECT current_database() AS name")).rows[0].name, name);
        verified = true;
      });
      await cleanup(async () => sql.end());
    }
    if (created && verified) await cleanup(async () => dropIsolatedDatabase(admin, name));
    await cleanup(async () => admin.end());
    fixtureError ??= cleanupError;
  }
  if (fixtureError) throw fixtureError;
}
