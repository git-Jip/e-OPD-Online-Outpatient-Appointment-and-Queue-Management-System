import { env } from "../config/env.js";
import { createOffsiteSnapshot } from "./offsiteBackupService.js";

const checkIntervalMs = 60 * 60 * 1000;
let activeRun;
let lastAttemptAt = null;
let lastFailureCategory = null;

async function checkForBackup() {
  if (activeRun) return activeRun;
  lastAttemptAt = new Date().toISOString();
  activeRun = createOffsiteSnapshot()
    .then((result) => {
      lastFailureCategory = null;
      if (result.snapshotId) {
        console.info("Offsite backup completed.", {
          snapshotId: result.snapshotId,
          medicalFileCount: result.medicalFileCount,
        });
      }
      return result;
    })
    .catch((error) => {
      lastFailureCategory = error.code || error.name;
      console.error("Offsite backup failed.", { category: lastFailureCategory });
      return { failed: true };
    })
    .finally(() => {
      activeRun = null;
    });
  return activeRun;
}

export function offsiteBackupRuntimeStatus() {
  return { running: Boolean(activeRun), lastAttemptAt, lastFailureCategory };
}

export function startOffsiteBackupScheduler() {
  if (
    env.NODE_ENV !== "production" ||
    env.EOPD_OFFSITE_BACKUP_RELEASE !== "enabled"
  ) {
    return () => {};
  }
  void checkForBackup();
  const timer = setInterval(() => void checkForBackup(), checkIntervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
