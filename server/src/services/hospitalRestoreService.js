import { execFile } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { promisify } from "node:util";
import pg from "pg";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { assertOnlineOnlyBackupArchive } from "../security/onlineOnlyBackup.js";
import { disconnectHospitalClients, publishDataChanged } from "../realtime.js";
import { createHospitalB2Store } from "./hospitalBackupB2.js";
import { readHospitalBackupConfig, hospitalBackupConfigFile } from "./hospitalBackupConfig.js";
import { createHospitalDatabaseSafety, hospitalDocumentReferences, verifyHospitalBackup, isHospitalBackupId } from "./hospitalBackupService.js";
import { checkHospitalRestoredDatabase, recoverHospitalDocuments, recoverHospitalDoctorPictures } from "./hospitalBackupRehearsal.js";
import { decryptToFile, encryptToFile } from "./offsiteBackupCrypto.js";
import { resolvePostgresTool, validateLocalRehearsalUrl } from "./postgresBackupTools.js";
import { medicalRequestDocumentDirectory, getMedicalRequestDocument } from "./documentStorageService.js";
import { readPriorityDocument } from "./priorityDocumentStorageService.js";
import { deleteDoctorPicture, readDoctorPicture } from "./doctorPictureStorage.js";
import { captureHospitalFinancialEvidence, mergeHospitalFinancialEvidence,
  revokeHospitalRestoredAccess, suppressHospitalRestoredDeliveries } from "./hospitalRestoreReconciliation.js";
import { reconcileHospitalRecoveryProviders } from "./paymentService.js";
import { captureHospitalSecurityState, preserveHospitalSecurityState } from "./hospitalRestoreSecurity.js";
import { readHospitalRestoreState, writeHospitalRestoreState, runPrivilegedRestore,
  waitForHospitalActivity, publicHospitalRestoreState } from "./hospitalRecoveryState.js";
import { tryHospitalBackupLock } from "./hospitalBackupLock.js";
import { writeAuditTrail } from "./auditService.js";

const execFileAsync = promisify(execFile);
const serverRoot = fileURLToPath(new URL("../../", import.meta.url));
const priorityDirectory = path.join(serverRoot, "storage", "priority-ids");
const uuid = /^[a-f0-9-]{36}$/;
const stageNamePattern = /^eopd_restore_[a-f0-9]{24}$/;

function targetIdentity(url) {
  return { host: url.hostname, port: url.port || "5432", database: decodeURIComponent(url.pathname.slice(1)),
    user: decodeURIComponent(url.username) };
}

function targetUrl(state) {
  const configured = new URL(env.DATABASE_URL);
  if (configured.searchParams.has("schema") && configured.searchParams.get("schema") !== "public") {
    throw new Error("Hospital recovery supports the public application schema.");
  }
  for (const option of ["schema", "connection_limit", "pool_timeout", "pgbouncer"]) configured.searchParams.delete(option);
  const url = validateLocalRehearsalUrl(configured.toString());
  if (["postgres", "template0", "template1"].includes(decodeURIComponent(url.pathname.slice(1)))) {
    throw new Error("A hospital restore cannot target a PostgreSQL maintenance database.");
  }
  if (state && JSON.stringify(state.target) !== JSON.stringify(targetIdentity(url))) {
    throw new Error("The configured hospital database differs from the recovery target.");
  }
  return url;
}

function rootFor(id) {
  if (!uuid.test(id)) throw new Error("Invalid hospital restore identifier.");
  return path.join(path.dirname(path.resolve(hospitalBackupConfigFile())), "restores", id);
}

async function connect(url) {
  const client = new pg.Client({ connectionString: url.toString(), connectionTimeoutMillis: 10_000 });
  try { await client.connect(); return client; } catch (error) { await client.end().catch(() => {}); throw error; }
}

async function postgresCommand(tool, url, args) {
  const configured = tool === "pg_restore" ? env.PG_RESTORE_PATH : env.PG_DUMP_PATH;
  const executable = await resolvePostgresTool(configured, tool);
  return execFileAsync(executable, [
    "--no-password", "--host", url.hostname.replace(/^\[|\]$/g, ""), "--port", url.port || "5432",
    "--username", decodeURIComponent(url.username), "--dbname", decodeURIComponent(url.pathname.slice(1)), ...args,
  ], { windowsHide: true, timeout: 10 * 60 * 1000, maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password), PGSSLMODE: "prefer" } });
}

async function archiveCompatibility(archive) {
  const executable = await resolvePostgresTool(env.PG_RESTORE_PATH, "pg_restore");
  const { stdout } = await execFileAsync(executable, ["--list", archive], {
    windowsHide: true, timeout: 60_000, maxBuffer: 8 * 1024 * 1024,
  });
  assertOnlineOnlyBackupArchive(stdout);
}

async function knownMigrations() {
  const directory = path.join(serverRoot, "prisma", "migrations");
  const entries = (await fs.readdir(directory, { withFileTypes: true })).filter(row => row.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name));
  return Promise.all(entries.map(async entry => ({
    name: entry.name,
    checksum: createHash("sha256").update(await fs.readFile(path.join(directory, entry.name, "migration.sql"))).digest("hex"),
  })));
}

async function upgradeStage(client, url, manifest, known) {
  const recorded = [...manifest.schema.migrations].sort((a, b) => a.name.localeCompare(b.name));
  if (!recorded.length || recorded.length > known.length ||
      recorded.some((row, index) => JSON.stringify(row) !== JSON.stringify(known[index]))) {
    throw new Error("This backup's migrations differ from the installed application.");
  }
  if (recorded.length < known.length) {
    await execFileAsync(process.execPath, [path.join(serverRoot, "node_modules", "prisma", "build", "index.js"),
      "migrate", "deploy"], {
      cwd: serverRoot, windowsHide: true, timeout: 5 * 60 * 1000, maxBuffer: 2 * 1024 * 1024,
      env: { ...process.env, DATABASE_URL: url.toString() },
    });
  }
  const upgraded = { ...manifest, schema: { ...manifest.schema, migrations: known } };
  await checkHospitalRestoredDatabase(client, upgraded);
  return upgraded;
}

async function assertRecoveryAdministrator(client, actor) {
  const result = await client.query([
    'SELECT u.id, u."firebaseUid" FROM public."User" u JOIN public."Role" r ON r.id = u."roleId"',
    'JOIN public."RolePermission" rp ON rp."roleId" = r.id',
    'JOIN public."Permission" p ON p.id = rp."permissionId"',
    "WHERE u.id = $1 AND u.status = 'ACTIVE' AND u.\"deletedAt\" IS NULL",
    "AND r.code = 'ADMIN' AND r.\"isActive\" AND p.code = 'MANAGE_BACKUPS'",
  ].join(" "), [actor.actorUserId]);
  const current = await prisma.user.findUnique({ where: { id: actor.actorUserId }, select: {
    firebaseUid: true, status: true, deletedAt: true,
    role: { select: { code: true, isActive: true, permissions: { select: { permission: { select: { code: true } } } } } },
  } });
  if (!result.rowCount || result.rows[0].firebaseUid !== current?.firebaseUid || current?.status !== "ACTIVE" ||
      current.deletedAt || current.role.code !== "ADMIN" || !current.role.isActive ||
      !current.role.permissions.some(grant => grant.permission.code === "MANAGE_BACKUPS")) {
    throw new Error("The selected snapshot must retain this administrator's active identity and backup permission.");
  }
}

async function save(state, changes = {}) {
  Object.assign(state, changes);
  await writeHospitalRestoreState(state);
}

async function audit(state, action, successful, actor = state.actor) {
  const exists = actor?.actorUserId && await prisma.user.findUnique({ where: { id: actor.actorUserId }, select: { id: true } });
  await writeAuditTrail({
    ...actor, actorUserId: exists?.id ?? null, action, entityType: "HOSPITAL_RESTORE",
    entityId: state.restoreId, outcome: successful ? "SUCCESS" : "FAILED",
    newValues: { snapshotId: state.snapshotId, source: state.source, phase: state.phase, requestedAt: state.startedAt },
  });
}

async function closeTargetConnections(url, lease) {
  await lease.assertLease();
  await prisma.$disconnect();
  const client = await connect(url);
  try {
    const foreign = await client.query("SELECT count(*)::int AS count FROM pg_stat_activity " +
      "WHERE datname = current_database() AND backend_type = 'client backend' AND usename <> current_user");
    if (foreign.rows[0].count) throw new AppError("Close other database connections before hospital recovery.", 409);
    await client.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity " +
      "WHERE datname = current_database() AND backend_type = 'client backend' AND usename = current_user " +
      "AND pid <> pg_backend_pid() AND pid <> $1", [lease.pid]);
  } finally { await client.end(); }
}

async function replaceDatabase(url, archive, lease) {
  await closeTargetConnections(url, lease);
  await postgresCommand("pg_restore", url, [
    "--clean", "--if-exists", "--exit-on-error", "--single-transaction", "--no-owner", "--no-privileges", archive,
  ]);
}

function assertBytes(bytes, metadata) {
  if (!metadata || bytes.length !== metadata.plaintextSize ||
      createHash("sha256").update(bytes).digest("hex") !== metadata.plaintextSha256) {
    throw new Error("A restored hospital file failed its integrity check.");
  }
}

async function verifyRecoveredStorage(client, manifest, state) {
  const files = new Map(state.createdFiles.map((file, index) => [file, manifest.documents[index]]));
  for (const reference of await hospitalDocumentReferences(client)) {
    const bytes = reference.kind === "priorityId"
      ? await readPriorityDocument(reference.path)
      : (await getMedicalRequestDocument(reference.path)).body;
    assertBytes(bytes, files.get(reference.path));
  }
  const pictures = (await client.query('SELECT "profilePicture" AS picture FROM public."DoctorProfile" WHERE "profilePicture" IS NOT NULL')).rows;
  for (const { picture } of pictures) {
    if (!state.createdPictures.some(row => row.objectKey === picture.objectKey)) throw new Error("Unmapped recovered photo.");
    const metadata = manifest.doctorPictures.find(row => row.plaintextSha256 === picture.sha256 && row.plaintextSize === picture.size);
    assertBytes(await readDoctorPicture(picture), metadata);
  }
}

async function cleanupArtifacts(state) {
  const errors = [];
  for (const file of state.createdFiles ?? []) {
    const resolved = path.resolve(file);
    if (![medicalRequestDocumentDirectory, priorityDirectory].some(root => path.dirname(resolved) === path.resolve(root)) ||
        !/^[a-f0-9-]{36}\.[a-z0-9]+$/.test(path.basename(resolved))) {
      errors.push("DOCUMENT_CLEANUP"); continue;
    }
    try {
      const info = await fs.lstat(resolved).catch(error => { if (error.code !== "ENOENT") throw error; });
      if (info?.isSymbolicLink() || (info && !info.isFile())) throw new Error("Invalid recovery artifact.");
      await fs.rm(resolved, { force: true });
    } catch { errors.push("DOCUMENT_CLEANUP"); }
  }
  for (const picture of state.createdPictures ?? []) {
    if (!picture.objectKey.startsWith("doctor-profile-pictures/" + state.restoreId + "/")) {
      errors.push("PICTURE_CLEANUP"); continue;
    }
    try { await deleteDoctorPicture(picture); } catch { errors.push("PICTURE_CLEANUP"); }
  }
  return errors;
}

async function cleanupStage(state) {
  if (state.stageDatabase) {
    if (!stageNamePattern.test(state.stageDatabase)) throw new Error("Unexpected recovery staging database.");
    const url = targetUrl(state); url.pathname = "/postgres";
    const client = await connect(url);
    try { await client.query('DROP DATABASE IF EXISTS "' + state.stageDatabase + '" WITH (FORCE)'); }
    finally { await client.end(); }
  }
  const work = path.join(rootFor(state.restoreId), "work");
  // The only recursive removal is this fixed child of a validated UUID recovery directory.
  const info = await fs.lstat(work).catch(error => { if (error.code !== "ENOENT") throw error; });
  if (info && (!info.isDirectory() || info.isSymbolicLink())) throw new Error("Invalid recovery workspace.");
  if (info) await fs.rm(work, { recursive: true, force: true });
}

async function rollback(state, config, lease) {
  if (!state.safety) throw new Error("No verified safety database is available.");
  const url = targetUrl(state);
  const root = rootFor(state.restoreId);
  const work = path.join(root, "work");
  await fs.mkdir(work, { recursive: true, mode: 0o700 });
  const archive = path.join(work, "rollback-" + randomUUID() + ".dump");
  await decryptToFile(path.join(root, state.safety.name), archive, config.key, state.safety);
  await archiveCompatibility(archive);
  await save(state, { active: true, phase: "ROLLING_BACK", authNotBefore: new Date().toISOString() });
  disconnectHospitalClients();
  await replaceDatabase(url, archive, lease);
  const client = await connect(url);
  try {
    await revokeHospitalRestoredAccess(client);
    state.suppressedMessages = await suppressHospitalRestoredDeliveries(client);
    await client.query('SELECT count(*) FROM public."PatientProfile"');
  } finally { await client.end(); }
  const cleanupErrors = await cleanupArtifacts(state);
  await save(state, { active: true, phase: "ROLLED_BACK", successful: false,
    cleanupErrors, completedAt: new Date().toISOString() });
  await audit(state, "HOSPITAL_RESTORE_ROLLED_BACK", true);
}

// Called under the shared PostgreSQL backup lock; only this function can replace the live schema.
export async function restoreHospitalBackup({ snapshotId, source, config, actor, restoreId = randomUUID(), lease }) {
  return runPrivilegedRestore(async () => {
    if (!isHospitalBackupId(snapshotId) || !["local", "b2"].includes(source)) throw new AppError("Invalid hospital recovery selection.", 400);
    const previous = await readHospitalRestoreState();
    if (previous.active || ["PREPARING", "QUIESCING", "SAFETY_COPY", "CUTOVER", "VALIDATING"].includes(previous.phase)) {
      throw new AppError("A hospital recovery already needs attention.", 409);
    }
    const url = targetUrl();
    const root = rootFor(restoreId);
    await fs.mkdir(path.join(root, "work"), { recursive: true, mode: 0o700 });
    const state = {
      version: 1, restoreId, snapshotId, source, actor, target: targetIdentity(url),
      active: false, phase: "PREPARING", startedAt: new Date().toISOString(),
      authNotBefore: previous.authNotBefore ?? null, createdFiles: [], createdPictures: [],
      stageDatabase: "eopd_restore_" + randomBytes(12).toString("hex"),
    };
    let stage;
    let offsite;
    try {
      await save(state);
      await save(state, { phase: "BACKUP_VERIFICATION" });
      const work = path.join(root, "work");
      let snapshot = path.join(config.localDirectory, snapshotId);
      if (source === "b2") {
        offsite = createHospitalB2Store(config.b2);
        snapshot = path.join(work, "snapshot");
        await offsite.download(snapshotId, snapshot, config.key);
      } else if (source !== "local") throw new Error("Unknown recovery source.");
      const manifest = await verifyHospitalBackup(snapshot, config.key);
      if (manifest.snapshotId !== snapshotId) throw new Error("Snapshot identifier mismatch.");
      const archive = path.join(work, "selected.dump");
      await decryptToFile(path.join(snapshot, manifest.database.name), archive, config.key, manifest.database);
      await archiveCompatibility(archive);
      const maintenanceUrl = new URL(url); maintenanceUrl.pathname = "/postgres";
      const maintenance = await connect(maintenanceUrl);
      try { await maintenance.query('CREATE DATABASE "' + state.stageDatabase + '"'); }
      finally { await maintenance.end(); }
      const stageUrl = new URL(url); stageUrl.pathname = "/" + state.stageDatabase;
      stage = await connect(stageUrl);
      await stage.query("DROP SCHEMA public");
      await postgresCommand("pg_restore", stageUrl, [
        "--exit-on-error", "--single-transaction", "--no-owner", "--no-privileges", archive,
      ]);
      await checkHospitalRestoredDatabase(stage, manifest);
      await save(state, { phase: "SCHEMA_VERIFICATION" });
      const known = await knownMigrations();
      const current = await connect(url);
      try {
        await checkHospitalRestoredDatabase(current, { schema: { migrations: known } });
      } finally { await current.end(); }
      const upgraded = await upgradeStage(stage, stageUrl, manifest, known);
      await assertRecoveryAdministrator(stage, actor);
      state.checks = { modules: await checkHospitalRestoredDatabase(stage, upgraded) };
      await save(state, { phase: "DOCUMENT_RECOVERY" });
      state.checks.documents = await recoverHospitalDocuments(stage, manifest, snapshot,
        { medicalDirectory: medicalRequestDocumentDirectory, priorityDirectory }, config.key,
        async file => { state.createdFiles.push(file); await save(state); });
      await save(state, { phase: "PICTURE_RECOVERY" });
      state.checks.doctorPictures = await recoverHospitalDoctorPictures(stage, manifest, snapshot, work,
        config.key, state.createdPictures, {
          namespace: restoreId, onCreate: async () => save(state),
        });
      await lease.assertLease();
      await save(state, { active: true, phase: "QUIESCING" });
      publishDataChanged();
      await waitForHospitalActivity();
      await assertRecoveryAdministrator(stage, actor);
      await save(state, { phase: "SAFETY_COPY" });
      state.safety = await createHospitalDatabaseSafety(url.toString(), root, config.key);
      await save(state);
      const live = await connect(url);
      let evidence;
      let security;
      try {
        evidence = await captureHospitalFinancialEvidence(live);
        security = await captureHospitalSecurityState(live);
      } finally { await live.end(); }
      state.financialEvidence = await encryptToFile(Readable.from([Buffer.from(JSON.stringify(evidence))]),
        path.join(root, "finance.enc"), config.key);
      state.financialReview = await mergeHospitalFinancialEvidence(stage, evidence);
      state.securityReview = await preserveHospitalSecurityState(stage, security);
      await assertRecoveryAdministrator(stage, actor);
      state.suppressedMessages = await suppressHospitalRestoredDeliveries(stage);
      await revokeHospitalRestoredAccess(stage);
      const prepared = path.join(work, "prepared.dump");
      await postgresCommand("pg_dump", stageUrl, [
        "--format=custom", "--schema=public", "--no-owner", "--no-privileges", "--file", prepared,
      ]);
      await archiveCompatibility(prepared);
      await stage.end(); stage = null;
      await closeTargetConnections(url, lease);
      // This durable intent precedes the transaction. On any ambiguous outcome, recovery uses the safety archive.
      await save(state, { phase: "CUTOVER", cutoverStarted: true, authNotBefore: new Date().toISOString() });
      disconnectHospitalClients();
      await replaceDatabase(url, prepared, lease);
      await save(state, { phase: "VALIDATING" });
      const restored = await connect(url);
      try {
        state.checks.modules = await checkHospitalRestoredDatabase(restored, upgraded);
        await verifyRecoveredStorage(restored, manifest, state);
      } finally { await restored.end(); }
      state.providers = await reconcileHospitalRecoveryProviders();
      await audit(state, "HOSPITAL_RESTORE_DATABASE_REPLACED", true);
      await save(state, { phase: "REVIEW", successful: true, completedAt: new Date().toISOString() });
      return { successful: true };
    } catch (error) {
      state.failurePhase = state.phase;
      console.error("Hospital recovery stopped during " + state.phase + ".");
      if (state.cutoverStarted) {
        try { await rollback(state, config, lease); }
        catch {
          await save(state, { active: true, phase: "RECOVERY_REQUIRED", successful: false });
          console.error("The safety database could not be restored. Hospital maintenance remains active.");
        }
      } else {
        const cleanupErrors = await cleanupArtifacts(state);
        await save(state, { active: false, phase: "FAILED", successful: false,
          completedAt: new Date().toISOString(), cleanupErrors });
      }
      await audit(state, "HOSPITAL_RESTORE_FAILED", false).catch(() => {});
      return { successful: false, error };
    } finally {
      offsite?.close();
      await stage?.end().catch(() => {});
      await cleanupStage(state).catch(() => console.error("The hospital recovery workspace requires cleanup."));
      publishDataChanged();
    }
  });
}

export async function hospitalRestoreStatus() {
  const state = await readHospitalRestoreState();
  return {
    ...publicHospitalRestoreState(state), snapshotId: state.snapshotId ?? null, source: state.source ?? null,
    failurePhase: state.failurePhase ?? null, checks: state.checks ?? null,
    financialReview: state.financialReview ?? null, providers: state.providers ?? null,
    securityReview: state.securityReview ?? null,
    suppressedMessages: state.suppressedMessages ?? 0, cleanupErrors: state.cleanupErrors ?? [],
    canReopen: ["REVIEW", "ROLLED_BACK"].includes(state.phase) && state.active,
    canRollback: Boolean(state.safety) && ["REVIEW", "RECOVERY_REQUIRED"].includes(state.phase),
  };
}

export async function finishHospitalRecovery(actor, { restoreId, decision, acknowledgeRecovery }) {
  const lease = await tryHospitalBackupLock();
  if (!lease) throw new AppError("A backup or recovery operation is still running.", 409);
  try {
    return await runPrivilegedRestore(async () => {
      const state = await readHospitalRestoreState();
      targetUrl(state);
      if (state.restoreId !== restoreId || !state.active) throw new AppError("This recovery is no longer active.", 409);
      if (decision === "rollback") {
        if (!["REVIEW", "RECOVERY_REQUIRED"].includes(state.phase)) throw new AppError("Rollback is unavailable in this recovery phase.", 409);
        try {
          await rollback(state, await readHospitalBackupConfig(), lease);
          await cleanupStage(state);
        } catch {
          await save(state, { active: true, phase: "RECOVERY_REQUIRED", successful: false });
          throw new AppError("The safety database could not be restored. Maintenance remains active; sign in again before retrying recovery.", 503);
        }
      } else {
        if (!acknowledgeRecovery || !["REVIEW", "ROLLED_BACK"].includes(state.phase)) {
          throw new AppError("Review recovered payments, notifications, and records before reopening.", 409);
        }
        await audit(state, "HOSPITAL_RESTORE_REOPEN_AUTHORIZED", true, actor);
        await save(state, { active: false, phase: state.phase === "ROLLED_BACK" ? "ROLLBACK_COMPLETE" : "COMPLETE",
          reopenedAt: new Date().toISOString(), reopenedBy: actor.actorUserId });
      }
      publishDataChanged();
      return hospitalRestoreStatus();
    });
  } finally { await lease.release(); }
}

// The journal is outside PostgreSQL so an interrupted schema replacement cannot erase the recovery intent.
export async function recoverInterruptedHospitalRestore() {
  return runPrivilegedRestore(async () => {
    const state = await readHospitalRestoreState();
    if (["IDLE", "COMPLETE", "ROLLBACK_COMPLETE", "FAILED", "REVIEW", "ROLLED_BACK"].includes(state.phase)) return;
    if (state.unreadable) { console.error("The hospital recovery journal requires operator repair."); return; }
    const lease = await tryHospitalBackupLock();
    if (!lease) throw new Error("Hospital recovery cannot start while another backup operation is active.");
    try {
      targetUrl(state);
      if (state.cutoverStarted) {
        await rollback(state, await readHospitalBackupConfig(), lease);
      } else {
        await cleanupArtifacts(state);
        await save(state, { active: false, phase: "FAILED", successful: false, failurePhase: state.phase,
          completedAt: new Date().toISOString() });
      }
      await cleanupStage(state);
    } catch {
      await save(state, { active: true, phase: "RECOVERY_REQUIRED", successful: false });
      console.error("Interrupted hospital recovery needs operator attention. Maintenance remains active.");
    } finally { await lease.release(); }
  });
}
