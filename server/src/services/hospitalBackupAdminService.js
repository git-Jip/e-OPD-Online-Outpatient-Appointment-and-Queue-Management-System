import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { AppError } from "../common/utils/AppError.js";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { publishDataChanged } from "../realtime.js";
import { writeAuditTrail } from "./auditService.js";
import { createHospitalB2Store } from "./hospitalBackupB2.js";
import { readHospitalBackupConfig } from "./hospitalBackupConfig.js";
import { executeHospitalBackupRun, notifyHospitalBackupHealth } from "./hospitalBackupCycle.js";
import { notifyAdministrators } from "./adminNotificationService.js";
import { tryHospitalBackupLock } from "./hospitalBackupLock.js";
import { hospitalBackupSchedulerStatus } from "./hospitalBackupScheduler.js";
import { isHospitalBackupId, listHospitalBackups, newHospitalBackupId } from "./hospitalBackupService.js";
import { rehearseHospitalBackup } from "./hospitalBackupRehearsal.js";
import { hospitalRestoreStatus, restoreHospitalBackup } from "./hospitalRestoreService.js";
import { readHospitalRestoreState, runPrivilegedRestore } from "./hospitalRecoveryState.js";

let activeOperation = null;
let lastOperation = null;

async function optionalConfiguration() {
  try {
    return await readHospitalBackupConfig();
  } catch {
    return null;
  }
}

async function requiredConfiguration() {
  const config = await optionalConfiguration();
  if (!config || !["localhost", "127.0.0.1", "[::1]"].includes(new URL(env.DATABASE_URL).hostname)) {
    throw new AppError("Configure complete backups on the local hospital server first.", 409);
  }
  return config;
}

async function readReports(directory) {
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return { reports: [], unreadable: 0 };
    throw error;
  }
  const reports = [];
  let unreadable = 0;
  for (const entry of entries) {
    if (!entry.isFile() || !/^[a-f0-9-]{36}\.json$/.test(entry.name)) continue;
    try {
      const report = JSON.parse(await fs.readFile(path.join(directory, entry.name), "utf8"));
      if (report?.version !== 1) continue;
      if ((report.snapshotId != null && !isHospitalBackupId(report.snapshotId)) ||
          !/^[a-f0-9-]{36}$/.test(report.rehearsalId ?? "") ||
          !["local", "b2"].includes(report.source) || !Number.isFinite(Date.parse(report.startedAt)) ||
          !Array.isArray(report.errors) || ![true, false, null].includes(report.successful)) {
        throw new Error("Invalid restore-test report.");
      }
      reports.push({
        rehearsalId: report.rehearsalId,
        snapshotId: report.snapshotId,
        source: report.source,
        startedAt: report.startedAt,
        completedAt: report.completedAt,
        durationMs: report.durationMs,
        successful: report.successful,
        checks: report.checks,
        errors: report.errors,
      });
    } catch {
      unreadable++;
    }
  }
  return { reports: reports.sort((a, b) => b.startedAt.localeCompare(a.startedAt)), unreadable };
}

function serializedRun(run) {
  return Object.fromEntries(Object.entries(run).map(([name, value]) => [
    name, typeof value === "bigint" ? value.toString() : value,
  ]));
}

export async function listHospitalBackupRegister({ page = 1, snapshotId = null } = {}) {
  const config = await optionalConfiguration();
  const runs = await prisma.hospitalBackupRun.findMany({ orderBy: { scheduledAt: "desc" } });
  const rows = new Map(runs.map(run => [run.snapshotId, {
    ...serializedRun(run), scope: "DATABASE_AND_FILES", tracked: true, localAvailable: false,
  }]));
  const issues = [];
  let reports = [];
  let localAvailabilityChecked = false;
  if (config) {
    const [catalogs, history] = await Promise.allSettled([
      listHospitalBackups(config.localDirectory), readReports(config.reportDirectory),
    ]);
    if (catalogs.status === "rejected") issues.push("The local backup drive could not be read.");
    else {
      localAvailabilityChecked = true;
      for (const catalog of catalogs.value) {
        const row = rows.get(catalog.snapshotId) ?? {
          snapshotId: catalog.snapshotId, capturedAt: catalog.createdAt, scope: "DATABASE_AND_FILES", tracked: false,
        };
        row.localAvailable = !row.localPrunedAt;
        row.localVerifiedAt ??= catalog.verifiedAt ?? null;
        if (!row.snapshotBytes) {
          const files = await fs.readdir(path.join(config.localDirectory, catalog.snapshotId), { withFileTypes: true });
          let bytes = 0n;
          for (const file of files.filter(file => file.isFile())) {
            bytes += (await fs.stat(path.join(config.localDirectory, catalog.snapshotId, file.name), { bigint: true })).size;
          }
          row.snapshotBytes = bytes.toString();
        }
        rows.set(catalog.snapshotId, row);
      }
    }
    if (history.status === "rejected") issues.push("Restore-test history could not be read.");
    else {
      reports = history.value.reports;
      if (history.value.unreadable) issues.push("Some restore-test reports could not be read.");
    }
  }
  for (const report of reports) {
    if (!report.snapshotId) continue;
    const row = rows.get(report.snapshotId) ?? {
      snapshotId: report.snapshotId,
      capturedAt: report.snapshotId.slice(0, 24).replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/, "T$1:$2:$3.$4Z"),
      scope: "DATABASE_AND_FILES", tracked: false, localAvailable: false,
    };
    if (!row.latestTest) row.latestTest = report;
    if (report.successful && report.source === "b2" && !row.offsitePrunedAt) {
      row.offsiteVerifiedAt ??= report.completedAt;
    }
    if (report.successful && report.source === "local" && row.localAvailable) {
      row.localVerifiedAt ??= report.completedAt;
    }
    rows.set(report.snapshotId, row);
  }
  const snapshots = [...rows.values()].sort((a, b) =>
    new Date(b.capturedAt ?? b.scheduledAt) - new Date(a.capturedAt ?? a.scheduledAt));
  for (const row of snapshots) {
    row.failures = [row.captureFailure, row.localFailure, row.offsiteFailure, row.maintenanceFailure].filter(Boolean);
    row.canRetry = row.tracked && !row.localPrunedAt && !row.offsitePrunedAt &&
      (!row.completedAt || row.failures.length > 0);
  }
  const matching = snapshotId ? snapshots.filter(row => row.snapshotId === snapshotId) : snapshots;
  const pageSize = 5;
  const totalPages = Math.max(1, Math.ceil(matching.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  return {
    configured: Boolean(config), schedulingEnabled: Boolean(env.EOPD_HOSPITAL_BACKUP_CONFIG),
    localAvailabilityChecked,
    managedByHospitalWorker: !["localhost", "127.0.0.1", "[::1]"].includes(new URL(env.DATABASE_URL).hostname),
    retentionConfigured: Boolean(config?.b2.retention),
    retention: { frequentDays: 7, dailyDays: 30, monthlyMonths: 3 },
    operation: activeOperation ?? hospitalBackupSchedulerStatus(),
    lastOperation,
    recovery: await hospitalRestoreStatus(),
    snapshots: matching.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    pagination: { page: currentPage, pageSize, totalPages, total: matching.length },
    rehearsals: reports.slice(0, 100),
    issues,
  };
}

async function performOperation(operation, actor, action) {
  if (activeOperation || (await readHospitalRestoreState()).active) throw new AppError("A backup or recovery operation is already running.", 409);
  const lease = await tryHospitalBackupLock();
  if (!lease) throw new AppError("A backup or restore test is already running.", 409);
  try {
    await writeAuditTrail({
      ...actor, action: "HOSPITAL_BACKUP_OPERATION_REQUESTED", entityType: "HOSPITAL_BACKUP",
      entityId: operation.snapshotId, newValues: { kind: operation.kind, operationId: operation.id },
    });
  } catch (error) {
    await lease.release();
    throw error;
  }
  activeOperation = operation;
  lastOperation = null;
  publishDataChanged();
  const execute = async () => {
    try {
      const outcome = await action(lease);
      const successful = outcome.successful ?? Boolean(outcome.completedAt);
      lastOperation = { ...operation, successful, completedAt: new Date().toISOString() };
      await writeAuditTrail({
        ...actor, action: "HOSPITAL_BACKUP_OPERATION_COMPLETED", entityType: "HOSPITAL_BACKUP",
        entityId: operation.snapshotId, outcome: successful ? "SUCCESS" : "FAILED",
        newValues: { kind: operation.kind, operationId: operation.id, successful },
      });
    } catch {
      lastOperation = { ...operation, successful: false, completedAt: new Date().toISOString(),
        error: "The operation failed. Review its copy or restore-test result and try again." };
      console.error("An administrator hospital backup operation failed.");
    } finally {
      if (!(await readHospitalRestoreState()).active) {
        await notifyHospitalBackupHealth(prisma, new Date(), notifyAdministrators)
          .catch(() => console.error("Unable to send hospital backup health alerts."));
      }
      await lease.release().catch(() => console.error("Unable to release the hospital backup operation lock."));
      activeOperation = null;
      publishDataChanged();
    }
  };
  void (operation.kind === "restore" ? runPrivilegedRestore(execute) : execute());
  return operation;
}

export async function startHospitalBackup(actor, snapshotId = null) {
  const config = await requiredConfiguration();
  let run;
  if (snapshotId) {
    run = await prisma.hospitalBackupRun.findUnique({ where: { snapshotId } });
    if (!run) throw new AppError("The backup run was not found.", 404);
    if (run.localPrunedAt || run.offsitePrunedAt) throw new AppError("This backup has been retired. Create a fresh backup.", 409);
  }
  const operation = {
    id: randomUUID(), kind: snapshotId ? "retry" : "create",
    snapshotId: snapshotId ?? newHospitalBackupId(), startedAt: new Date().toISOString(),
  };
  return performOperation(operation, actor, async lease => {
    const b2 = createHospitalB2Store(config.b2, { requireProtection: Boolean(env.EOPD_HOSPITAL_BACKUP_CONFIG) });
    try {
      if (snapshotId) {
        run = await prisma.hospitalBackupRun.findUniqueOrThrow({ where: { snapshotId } });
        if (run.localPrunedAt || run.offsitePrunedAt) throw new AppError("This backup has been retired. Create a fresh backup.", 409);
      } else {
        run = await prisma.hospitalBackupRun.create({
          data: { scheduledAt: new Date(), snapshotId: operation.snapshotId },
        });
      }
      return await executeHospitalBackupRun({
        run, database: prisma, config, b2, clock: () => new Date(), assertLease: lease.assertLease,
        automaticRetry: false,
      });
    } finally {
      b2.close();
    }
  });
}

export async function startHospitalRestoreTest(actor, snapshotId, source) {
  const config = await requiredConfiguration();
  const register = await listHospitalBackupRegister({ snapshotId });
  const snapshot = register.snapshots.find(row => row.snapshotId === snapshotId);
  if (!snapshot) throw new AppError("The snapshot was not found in the backup register.", 404);
  if ((source === "local" && !snapshot.localAvailable) ||
      (source === "b2" && (!snapshot.offsiteVerifiedAt || snapshot.offsitePrunedAt))) {
    throw new AppError("The selected backup copy is unavailable.", 409);
  }
  const operation = { id: randomUUID(), kind: "rehearse", snapshotId, source, startedAt: new Date().toISOString() };
  return performOperation(operation, actor, async () => {
    const maintenance = new URL(env.DATABASE_URL);
    maintenance.pathname = "/postgres";
    maintenance.search = "";
    maintenance.hash = "";
    return rehearseHospitalBackup({
      source: source === "local"
        ? { type: "local", snapshotId, directory: path.join(config.localDirectory, snapshotId) }
        : { type: "b2", snapshotId, config: config.b2 },
      key: config.key, maintenanceUrl: maintenance.toString(),
      reportDirectory: config.reportDirectory, rehearsalId: operation.id,
    });
  });
}

export async function getHospitalSnapshotRetention(snapshotId) {
  const config = await requiredConfiguration();
  const b2 = createHospitalB2Store(config.b2);
  try {
    return await b2.retentionStatus(snapshotId);
  } catch {
    throw new AppError("B2 retention details could not be read. Check the key's metadata permissions and connection.", 503);
  } finally {
    b2.close();
  }
}

export async function startHospitalProductionRestore(actor, snapshotId, source, confirmation) {
  if (confirmation !== snapshotId) throw new AppError("Type the full selected snapshot identifier to confirm recovery.", 400);
  const config = await requiredConfiguration();
  const register = await listHospitalBackupRegister({ snapshotId });
  const snapshot = register.snapshots[0];
  if (!snapshot || (source === "local" && !snapshot.localAvailable) ||
      (source === "b2" && (!snapshot.offsiteVerifiedAt || snapshot.offsitePrunedAt))) {
    throw new AppError("The selected backup copy is unavailable.", 409);
  }
  if (!register.rehearsals.some(row => row.snapshotId === snapshotId && row.source === source && row.successful)) {
    throw new AppError("Complete a successful restore test for this snapshot and copy before production recovery.", 409);
  }
  const operation = { id: randomUUID(), kind: "restore", snapshotId, source, startedAt: new Date().toISOString() };
  return performOperation(operation, actor, lease => restoreHospitalBackup({
    snapshotId, source, config, actor, restoreId: operation.id, lease,
  }));
}
