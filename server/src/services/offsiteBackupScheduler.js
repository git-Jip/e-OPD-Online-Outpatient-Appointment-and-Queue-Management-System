import { env } from "../config/env.js";
import { createOffsiteSnapshot } from "./offsiteBackupService.js";
import { notifyAdministrators } from "./adminNotificationService.js";
import { runHospitalSystemTask } from "./hospitalRecoveryState.js";

const checkIntervalMs = 60 * 60 * 1000;
let activeRun;
let lastAttemptAt = null;
let lastFailureCategory = null;

async function checkForBackup() {
  if (activeRun) return activeRun;
  lastAttemptAt = new Date().toISOString();
  activeRun = runHospitalSystemTask(() => createOffsiteSnapshot()
    .then((result) => {
      lastFailureCategory = null;
      if (result.snapshotId) {
        console.info("Offsite backup completed.", {
          snapshotId: result.snapshotId,
          medicalFileCount: result.medicalFileCount,
        });
        void notifyAdministrators({
          title: "Offsite backup completed",
          message: "An encrypted offsite backup completed successfully.",
          key: `offsite-completed:${result.snapshotId}`,
        }).catch((error) => console.error("Unable to notify administrators of offsite backup.", error));
      }
      return result;
    })
    .catch((error) => {
      lastFailureCategory = error.code || error.name;
      console.error("Offsite backup failed.", { category: lastFailureCategory });
      void notifyAdministrators({
        title: "Offsite backup failed",
        message: "The encrypted offsite backup failed. Check the backup service logs and storage configuration.",
        key: `offsite-failed:${lastAttemptAt}`,
      }).catch((notificationError) => console.error("Unable to notify administrators of offsite backup failure.", notificationError));
      return { failed: true };
    }))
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
