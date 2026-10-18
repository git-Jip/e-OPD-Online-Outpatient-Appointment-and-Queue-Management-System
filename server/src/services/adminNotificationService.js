import { createHash } from "node:crypto";
import { prisma } from "../config/prisma.js";
import { publishDataChanged } from "../realtime.js";

const auditAlerts = {
  USER_CREATED: ["Account created", "A personnel account was created."],
  USER_STATUS_CHANGED: ["Account status changed", "A personnel account status was changed."],
  USER_ROLE_ASSIGNED: ["Account role changed", "A personnel account role was changed."],
  USER_ARCHIVED: ["Account archived", "A personnel account was archived."],
  USER_RESTORED: ["Account restored", "A personnel account was restored."],
  ROLE_PERMISSIONS_UPDATED: ["Permissions changed", "Role permissions were changed. Review the audit trail."],
  USER_MFA_RECOVERY_COMPLETED: ["MFA recovery completed", "An account's MFA factor was reset. Review the audit trail."],
  USER_MFA_RECOVERY_PARTIAL: ["MFA recovery needs review", "An MFA recovery only partly completed. Review the audit trail."],
  MFA_RECOVERY_CODE_USED: ["MFA recovery code used", "A recovery code was used to sign in. Review the audit trail."],
  SERVICE_PRICE_RULE_CREATED: ["Price rule created", "A service price rule was created."],
  SERVICE_PRICE_RULE_UPDATED: ["Price rule changed", "A service price rule was updated."],
  PATIENT_RECORD_CLAIM_ESCALATED: ["Record dispute escalated", "OPD staff escalated a patient record link dispute for administrator review."],
  BULK_PATIENT_ARCHIVE_FAILED: ["Bulk archive needs review", "Staff reported that one or more selected patient archives failed."],
  BACKUP_CREATED: ["Backup completed", "An encrypted local database backup completed."],
};

function dayKey(now) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}

function localHour(now) {
  return Number(new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila", hour: "2-digit", hourCycle: "h23",
  }).format(now));
}

export async function notifyAdministrators({ title, message, key, database = prisma }) {
  const admins = await database.user.findMany({
    where: {
      status: "ACTIVE", deletedAt: null,
      role: { code: "ADMIN", isActive: true },
    },
    select: { id: true },
  });
  if (!admins.length) return 0;
  const result = await database.notification.createMany({
    data: admins.map(({ id }) => ({
      userId: id, type: "GENERAL", channel: "IN_APP", status: "SENT",
      title, message, sentAt: new Date(),
      deduplicationKey: `admin:${key}:${id}`,
    })),
    skipDuplicates: true,
  });
  if (result.count) publishDataChanged();
  return result.count;
}

export async function alertForAdminAudit(
  database = prisma,
  now = new Date(),
  since = new Date(now.getTime() - 24 * 60 * 60 * 1000),
) {
  let created = 0;
  let cursor;
  do {
    const events = await database.auditTrail.findMany({
      where: {
        action: { in: Object.keys(auditAlerts) },
        createdAt: { gte: since },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 500,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, action: true, entityId: true, newValues: true },
    });
    for (const event of events) {
      const [title, baseMessage] = auditAlerts[event.action];
      const message = event.action === "PATIENT_RECORD_CLAIM_ESCALATED"
        ? `Record link request ${event.entityId} was escalated. Staff reason: ${String(event.newValues?.reason ?? "No reason recorded.").slice(0, 500)} Coordinate with OPD staff.`
        : event.action === "BULK_PATIENT_ARCHIVE_FAILED"
          ? `Staff reported ${event.newValues?.failureCount ?? "one or more"} failed archives among ${event.newValues?.selectedCount ?? "the"} selected patients. Review the audit trail.`
          : baseMessage;
      const key = event.action === "PATIENT_RECORD_CLAIM_ESCALATED"
        ? `record-dispute:${event.entityId}` : `audit:${event.id}`;
      created += await notifyAdministrators({ title, message, key, database });
    }
    cursor = events.length === 500 ? events.at(-1).id : null;
  } while (cursor);
  return created;
}

export async function alertForAdminSignIn({ userId, sessionId, database = prisma }) {
  if (!sessionId) return;
  const fingerprint = createHash("sha256").update(`${userId}:${sessionId}`).digest("hex").slice(0, 32);
  const earlier = await database.auditTrail.findFirst({
    where: { actorUserId: userId, action: "ADMIN_SIGN_IN", entityType: "ADMIN_SESSION", entityId: fingerprint },
    select: { id: true },
  });
  if (earlier) return;
  await database.auditTrail.create({
    data: { actorUserId: userId, action: "ADMIN_SIGN_IN", entityType: "ADMIN_SESSION", entityId: fingerprint },
  });
  await notifyAdministrators({
    title: "Administrator sign-in",
    message: "An administrator completed a new sign-in session. Review the audit trail if this was unexpected.",
    key: `sign-in:${fingerprint}`, database,
  });
}

export async function alertForOperationalFailures(database = prisma, now = new Date()) {
  const since = new Date(now.getTime() - 15 * 60 * 1000);
  const [failedMessages, failedPayments] = await Promise.all([
    database.notification.count({ where: { channel: "SMS", status: "FAILED", lastAttemptAt: { gte: since } } }),
    database.auditTrail.count({ where: {
      action: { in: ["PAYMONGO_CHECKOUT_FAILED", "PAYMONGO_CHECKOUT_RECONCILIATION_REQUIRED"] },
      createdAt: { gte: since },
    } }),
  ]);
  let created = 0;
  let cursor;
  do {
    const failedBackups = await database.backupRecord.findMany({
      where: { status: "FAILED", createdAt: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true }, take: 100,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    for (const backup of failedBackups) {
      created += await notifyAdministrators({
        title: "Backup failed", message: "An encrypted local database backup failed. Review backup status and server logs.",
        key: `backup-failed:${backup.id}`, database,
      });
    }
    cursor = failedBackups.length === 100 ? failedBackups.at(-1).id : null;
  } while (cursor);
  if (failedMessages >= 3) {
    const firstFailure = await database.notification.findFirst({
      where: { channel: "SMS", status: "FAILED", lastAttemptAt: { gte: since } },
      orderBy: [{ lastAttemptAt: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    const recentAlert = await database.notification.findFirst({
      where: {
        channel: "IN_APP", title: "Repeated message delivery failures",
        deduplicationKey: { startsWith: "admin:sms-failures:" },
        createdAt: { gte: since },
      },
      select: { id: true },
    });
    if (firstFailure && !recentAlert) {
      created += await notifyAdministrators({
        title: "Repeated message delivery failures",
        message: `${failedMessages} SMS delivery attempts failed in the last 15 minutes. Review delivery records.`,
        key: `sms-failures:${firstFailure.id}`, database,
      });
    }
  }
  if (failedPayments >= 3) {
    const firstFailure = await database.auditTrail.findFirst({
      where: {
        action: { in: ["PAYMONGO_CHECKOUT_FAILED", "PAYMONGO_CHECKOUT_RECONCILIATION_REQUIRED"] },
        createdAt: { gte: since },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    const recentAlert = await database.notification.findFirst({
      where: {
        channel: "IN_APP", title: "Repeated payment checkout problems",
        deduplicationKey: { startsWith: "admin:payment-failures:" },
        createdAt: { gte: since },
      },
      select: { id: true },
    });
    if (firstFailure && !recentAlert) {
      created += await notifyAdministrators({
        title: "Repeated payment checkout problems",
        message: `${failedPayments} checkout failures or reconciliation exceptions occurred in the last 15 minutes. Review payment operations.`,
        key: `payment-failures:${firstFailure.id}`, database,
      });
    }
  }
  return created;
}

export async function sendAdminDailySummary(database = prisma, now = new Date()) {
  if (localHour(now) < 8) return 0;
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const [failedBackups, failedMessages, pendingCheckoutReviews, pendingRecordClaims, completedBackups] = await Promise.all([
    database.backupRecord.count({ where: { status: "FAILED", createdAt: { gte: since } } }),
    database.notification.count({ where: { channel: "SMS", status: "FAILED", lastAttemptAt: { gte: since } } }),
    database.paymentCheckoutSession.count({ where: { reconciliationStatus: "PENDING" } }),
    database.patientRecordClaim.count({ where: { status: "PENDING" } }),
    database.backupRecord.count({ where: { status: "COMPLETED", completedAt: { gte: since } } }),
  ]);
  return notifyAdministrators({
    title: "Daily administrator summary",
    message: `Last 24 hours: ${failedBackups} failed backups, ${failedMessages} failed SMS deliveries, ${completedBackups} completed local backups. Current work: ${pendingCheckoutReviews} checkout reviews and ${pendingRecordClaims} record link requests.`,
    key: `daily:${dayKey(now)}`, database,
  });
}
