import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { notifyAdministrators } from "./adminNotificationService.js";
import { createHospitalB2Store } from "./hospitalBackupB2.js";
import { notifyHospitalBackupHealth, runHospitalBackupCycle } from "./hospitalBackupCycle.js";
import { readHospitalBackupConfig } from "./hospitalBackupConfig.js";
import { tryHospitalBackupLock } from "./hospitalBackupLock.js";
import { publishDataChanged } from "../realtime.js";
import { runHospitalSystemTask } from "./hospitalRecoveryState.js";

const checkIntervalMs = 60_000;
let scheduledOperation = null;

export function hospitalBackupSchedulerStatus() {
  return scheduledOperation;
}

async function runScheduledBackup() {
  const config = await readHospitalBackupConfig(env.EOPD_HOSPITAL_BACKUP_CONFIG);
  const lease = await tryHospitalBackupLock();
  if (!lease) return;
  const b2 = createHospitalB2Store(config.b2, { requireProtection: true });
  try {
    scheduledOperation = { kind: "scheduled", startedAt: new Date().toISOString() };
    publishDataChanged();
    const checkedAt = new Date();
    const run = await runHospitalBackupCycle({
      database: prisma, config, b2, clock: () => new Date(), assertLease: lease.assertLease,
    });
    if (run.lastAttemptAt >= checkedAt || run.maintenanceAt >= checkedAt) {
      console.info("Hospital backup status.", {
        snapshotId: run.snapshotId,
        attemptCount: run.attemptCount,
        retryAt: run.retryAt,
        localVerifiedAt: run.localVerifiedAt,
        offsiteVerifiedAt: run.offsiteVerifiedAt,
        failures: [run.captureFailure, run.localFailure, run.offsiteFailure, run.maintenanceFailure].filter(Boolean),
        localStoredBytes: run.localStoredBytes?.toString(),
        offsiteStoredBytes: run.offsiteStoredBytes?.toString(),
      });
    }
  } finally {
    b2.close();
    scheduledOperation = null;
    await lease.release();
    publishDataChanged();
  }
}

export function startHospitalBackupScheduler() {
  if (!env.EOPD_HOSPITAL_BACKUP_CONFIG || env.NODE_ENV === "test") return () => {};
  let running;
  let monitoring;
  let stopped = false;

  const monitor = () => {
    if (stopped) return;
    monitoring ??= runHospitalSystemTask(() => notifyHospitalBackupHealth(prisma, new Date(), notifyAdministrators))
      .catch(() => console.error("Unable to check hospital backup alerts."))
      .finally(() => { monitoring = null; });
  };

  function tick() {
    running ??= runHospitalSystemTask(() => runScheduledBackup())
      .catch(async () => {
        console.error("Hospital backup scheduler could not complete its check.");
        await notifyAdministrators({
          title: "Hospital backup scheduler needs attention",
          message: "The hospital backup scheduler could not run. Check the backup configuration and server logs.",
          key: "hospital-backup-scheduler:" + new Date().toISOString().slice(0, 10),
        }).catch(() => console.error("Unable to notify administrators of the hospital backup scheduler failure."));
      })
      .finally(() => {
        running = null;
        monitor();
      });
    monitor();
  }

  tick();
  const timer = setInterval(tick, checkIntervalMs);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
