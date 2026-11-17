import { execFile } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import pg from "pg";
import { decryptToFile } from "./offsiteBackupCrypto.js";
import { createHospitalBackup, verifyHospitalBackup } from "./hospitalBackupService.js";
import { checkHospitalRestoredDatabase, recoverHospitalDoctorPictures } from "./hospitalBackupRehearsal.js";
import { recoverHospitalCloudDocuments } from "./hospitalCloudDocuments.js";
import { hospitalDatabaseFingerprint, assertHospitalDatabaseFingerprint } from "./hospitalMigrationFingerprint.js";
import { resolvePostgresTool } from "./postgresBackupTools.js";

const exec = promisify(execFile);
const serverRoot = fileURLToPath(new URL("../../", import.meta.url));
const securityMigration = path.join(serverRoot, "prisma/migrations/20261116110000_protect_hosted_application_tables/migration.sql");
const stagePattern = /^eopd_migration_[a-f0-9]{24}$/;
const migrationLock = "7462371982383";

async function connect(options) {
  const client = new pg.Client(options);
  try { await client.connect(); return client; }
  catch (error) { await client.end().catch(() => {}); throw error; }
}

export async function checkEmptyHospitalTestProject(config, { allowedBucket = null } = {}) {
  const client = await connect(config.target.connection.clientOptions);
  try {
    const stream = client.connection.stream;
    if (!stream.encrypted || !stream.authorized) throw new Error("The test database connection is not verified TLS.");
    await client.query("BEGIN READ ONLY");
    const objects = (await client.query("SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace " +
      "WHERE n.nspname='public' AND c.relkind IN ('r','p','S','v','m','f')")).rowCount;
    const functions = (await client.query("SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'")).rowCount;
    const buckets = (await client.query("SELECT id, public FROM storage.buckets")).rows;
    const authUsers = Number((await client.query("SELECT count(*)::int AS count FROM auth.users")).rows[0].count);
    const bucketMatches = allowedBucket
      ? buckets.length === 1 && buckets[0].id === allowedBucket && buckets[0].public === false
      : buckets.length === 0;
    if (objects || functions || !bucketMatches || authUsers) throw new Error("The selected migration test project is not empty.");
    return { empty: true, tlsVerified: true, projectRef: config.target.reference };
  } finally { await client.query("ROLLBACK").catch(() => {}); await client.end(); }
}

async function postgresCommand(tool, connection, args) {
  const executable = await resolvePostgresTool(process.env[tool === "pg_dump" ? "PG_DUMP_PATH" : "PG_RESTORE_PATH"], tool);
  const url = connection.url;
  return exec(executable, ["--no-password", "--host", url.hostname.replace(/^\[|\]$/g, ""),
    "--port", url.port || "5432", "--username", decodeURIComponent(url.username),
    "--dbname", decodeURIComponent(url.pathname.slice(1)), ...args], {
    windowsHide: true, timeout: 10 * 60 * 1000, maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, ...connection.pgEnvironment },
  });
}

function localConnection(config, database) {
  const url = new URL(config.source.url);
  url.pathname = "/" + database;
  return { ...config.source, url, clientOptions: { ...config.source.clientOptions, connectionString: url.toString() } };
}

async function removeMigrationStage(admin, name) {
  if (!stagePattern.test(name)) throw new Error("Invalid migration staging database.");
  for (let attempt = 0; ; attempt++) {
    try { await admin.query('DROP DATABASE "' + name + '" WITH (FORCE)'); return; }
    catch (error) { if (error.code !== "42501" || attempt >= 20) throw error; await delay(500); }
  }
}

async function protectTestSchema(client) {
  await client.query("REVOKE ALL ON SCHEMA public FROM PUBLIC, anon, authenticated");
  await client.query("GRANT USAGE ON SCHEMA public TO CURRENT_USER");
}

async function verifyBrowserIsolation(client) {
  const result = await client.query("SELECT r.rolname, c.relname FROM pg_roles r CROSS JOIN pg_class c " +
    "JOIN pg_namespace n ON n.oid=c.relnamespace WHERE r.rolname IN ('anon','authenticated') " +
    "AND n.nspname='public' AND c.relkind IN ('r','p') AND (NOT c.relrowsecurity OR " +
    "has_table_privilege(r.oid,c.oid,'SELECT') OR has_table_privilege(r.oid,c.oid,'INSERT') OR " +
    "has_table_privilege(r.oid,c.oid,'UPDATE') OR has_table_privilege(r.oid,c.oid,'DELETE'))");
  if (result.rowCount) throw new Error("Browser roles still have direct access to hospital tables.");
  const schema = await client.query("SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') " +
    "AND has_schema_privilege(oid,'public','USAGE')");
  if (schema.rowCount) throw new Error("Browser roles still have application schema access.");
  return { browserRolesBlocked: true, rowSecurityEnabled: true };
}

export async function migrateHospitalToTestProject(config) {
  const migrationId = randomUUID();
  const runRoot = path.join(config.directory, "runs", migrationId);
  const work = path.join(runRoot, "work");
  await fs.mkdir(work, { recursive: true, mode: 0o700 });
  const reportPath = path.join(runRoot, "report.json");
  const report = { version: 1, migrationId, projectRef: config.target.reference,
    startedAt: new Date().toISOString(), phase: "PREFLIGHT", successful: false, sourceChanged: false };
  const save = () => fs.writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", { mode: 0o600, flush: true });
  await save();
  const stageName = "eopd_migration_" + randomBytes(12).toString("hex");
  const createdDocuments = [];
  const createdPictures = [];
  let stageCreated = false;
  let admin;
  let stage;
  let target;
  let storage;
  let bucketCreated = false;
  let targetLoaded = false;
  try {
    report.preflight = await checkEmptyHospitalTestProject(config);
    target = await connect(config.target.connection.clientOptions);
    const lock = await target.query("SELECT pg_try_advisory_lock($1::bigint) AS acquired", [migrationLock]);
    if (!lock.rows[0].acquired) throw new Error("Another test migration is already running.");
    report.phase = "SOURCE_SNAPSHOT"; await save();
    const snapshots = path.join(config.directory, "snapshots");
    const captured = await createHospitalBackup(snapshots, config.backup.BACKUP_ENCRYPTION_KEY);
    const snapshot = path.join(snapshots, captured.snapshotId);
    report.snapshotId = captured.snapshotId;
    const manifest = await verifyHospitalBackup(snapshot, config.backup.BACKUP_ENCRYPTION_KEY);
    const archive = path.join(work, "original.dump");
    await decryptToFile(path.join(snapshot, manifest.database.name), archive, config.backup.BACKUP_ENCRYPTION_KEY, manifest.database);

    report.phase = "LOCAL_STAGE"; await save();
    admin = await connect(localConnection(config, "postgres").clientOptions);
    await admin.query('CREATE DATABASE "' + stageName + '"'); stageCreated = true;
    const stageConnection = localConnection(config, stageName);
    stage = await connect(stageConnection.clientOptions);
    await stage.query("DROP SCHEMA public");
    await postgresCommand("pg_restore", stageConnection,
      ["--exit-on-error", "--single-transaction", "--no-owner", "--no-privileges", archive]);
    report.originalModules = await checkHospitalRestoredDatabase(stage, manifest);
    const original = await hospitalDatabaseFingerprint(stage, { ignoreStorage: true });
    await exec(process.execPath, [path.join(serverRoot, "node_modules/prisma/build/index.js"), "migrate", "deploy"], {
      cwd: serverRoot, env: { ...process.env, DATABASE_URL: stageConnection.url.toString() },
      windowsHide: true, timeout: 5 * 60 * 1000, maxBuffer: 2 * 1024 * 1024,
    });
    const upgraded = await hospitalDatabaseFingerprint(stage, { ignoreStorage: true });
    const withoutHistory = rows => Object.fromEntries(Object.entries(rows).filter(([table]) => table !== "_prisma_migrations"));
    assertHospitalDatabaseFingerprint(withoutHistory(original), withoutHistory(upgraded));

    report.phase = "PRIVATE_DOCUMENTS"; await save();
    const supabase = createClient(config.target.projectUrl, config.target.secretKey,
      { auth: { persistSession: false, autoRefreshToken: false } });
    const bucket = await supabase.storage.createBucket(config.target.bucket, { public: false });
    if (bucket.error) throw new Error("The private migration bucket could not be created.");
    bucketCreated = true;
    storage = supabase.storage.from(config.target.bucket);
    report.documents = await recoverHospitalCloudDocuments(stage, manifest, snapshot, config.backup.BACKUP_ENCRYPTION_KEY,
      storage, { bucket: config.target.bucket, migrationId, created: createdDocuments });
    report.phase = "ISOLATED_PHOTOS"; await save();
    report.doctorPictures = await recoverHospitalDoctorPictures(stage, manifest, snapshot, work,
      config.backup.BACKUP_ENCRYPTION_KEY, createdPictures, { namespace: migrationId });
    assertHospitalDatabaseFingerprint(upgraded, await hospitalDatabaseFingerprint(stage, { ignoreStorage: true }));
    const expected = await hospitalDatabaseFingerprint(stage);
    report.expectedTables = expected;

    report.phase = "TEST_DATABASE_IMPORT"; await save();
    // Recheck immediately before loading; never replace an existing application's records.
    await checkEmptyHospitalTestProject(config, { allowedBucket: config.target.bucket });
    await protectTestSchema(target);
    const portable = path.join(work, "portable.dump");
    await postgresCommand("pg_dump", stageConnection,
      ["--format=custom", "--schema=public", "--no-owner", "--no-privileges", "--file", portable]);
    const executable = await resolvePostgresTool(process.env.PG_RESTORE_PATH, "pg_restore");
    const listing = await exec(executable, ["--list", portable], { windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
    const toc = path.join(work, "restore.list");
    await fs.writeFile(toc, listing.stdout.split(/\r?\n/).filter(line =>
      !/^\d+;\s+\d+\s+\d+\s+(?:SCHEMA\s+-\s+public|COMMENT\s+-\s+SCHEMA\s+public)(?:\s|$)/.test(line)).join("\n"), { mode: 0o600 });
    await postgresCommand("pg_restore", config.target.connection,
      ["--exit-on-error", "--single-transaction", "--no-owner", "--no-privileges", "--use-list", toc, portable]);
    targetLoaded = true;
    await target.query(await fs.readFile(securityMigration, "utf8"));

    report.phase = "VERIFY_TEST_DATABASE"; await save();
    assertHospitalDatabaseFingerprint(expected, await hospitalDatabaseFingerprint(target));
    report.security = await verifyBrowserIsolation(target);
    report.modules = await checkHospitalRestoredDatabase(target, { schema: {
      migrations: (await stage.query('SELECT migration_name AS name, checksum FROM public."_prisma_migrations" ' +
        'WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name')).rows,
    } });
    const buckets = await target.query("SELECT public FROM storage.buckets WHERE id=$1", [config.target.bucket]);
    if (buckets.rows[0]?.public !== false) throw new Error("The migration document bucket is not private.");
    report.identitiesPreserved = true;
    report.allTablesVerified = Object.keys(expected).length;
    report.phase = "COMPLETE";
    report.successful = true;
    report.storageObjects = createdDocuments;
    report.photoObjects = createdPictures.map(picture => ({ bucket: picture.bucket, objectKey: picture.objectKey }));
  } catch (error) {
    report.failurePhase = report.phase;
    report.phase = "FAILED";
    report.errorCode = error.code ?? error.name;
    if (target && !targetLoaded) {
      const existing = await target.query("SELECT 1 FROM pg_tables WHERE schemaname='public'").catch(() => null);
      targetLoaded = !existing || existing.rowCount > 0;
    }
    if (!targetLoaded) {
      if (createdDocuments.length) {
        const removal = await storage.remove(createdDocuments);
        if (removal.error) report.documentCleanupRequired = true;
      }
      const { deleteDoctorPicture } = await import("./doctorPictureStorage.js");
      for (const picture of createdPictures) {
        if (!picture.objectKey.startsWith("doctor-profile-pictures/" + migrationId + "/")) continue;
        await deleteDoctorPicture(picture).catch(() => { report.photoCleanupRequired = true; });
      }
      if (bucketCreated && !report.documentCleanupRequired) {
        const supabase = createClient(config.target.projectUrl, config.target.secretKey, { auth: { persistSession: false } });
        const removed = await supabase.storage.deleteBucket(config.target.bucket);
        if (removed.error) report.bucketCleanupRequired = true;
      }
    } else report.testProjectReviewRequired = true;
    // Diagnostics stay private and are never printed with credentials or patient rows.
    await fs.writeFile(path.join(runRoot, "diagnostic.txt"), String(error.stack ?? error), { mode: 0o600 });
  } finally {
    await stage?.end().catch(() => {});
    if (stageCreated && stagePattern.test(stageName)) {
      try {
        await removeMigrationStage(admin, stageName);
        report.localStageRemoved = true;
      } catch { report.successful = false; report.localStageRemoved = false; }
    }
    await admin?.end().catch(() => {});
    await target?.end().catch(() => {});
    const actual = await fs.realpath(work);
    if (path.dirname(actual) === await fs.realpath(runRoot) && path.basename(actual) === "work") {
      await fs.rm(actual, { recursive: true, force: true });
    }
    report.completedAt = new Date().toISOString();
    await save();
  }
  return { ...report, reportPath };
}
