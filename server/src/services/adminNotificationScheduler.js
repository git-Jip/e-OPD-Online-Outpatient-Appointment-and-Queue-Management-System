import { prisma } from "../config/prisma.js";
import {
  alertForAdminAudit,
  alertForOperationalFailures,
  notifyAdministrators,
  sendAdminDailySummary,
} from "./adminNotificationService.js";
import { checkStaffNotifications } from "./staffNotificationService.js";
import { runHospitalSystemTask } from "./hospitalRecoveryState.js";

const intervalMs = 5 * 60 * 1000;
const outageThresholdMs = 15 * 60 * 1000;
let running = false;

export async function checkAdminNotifications(now = new Date(), database = prisma) {
  const lastHeartbeat = await database.auditTrail.findFirst({
    where: { action: "API_HEARTBEAT", entityType: "SERVICE", entityId: "e-opd-api" },
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true },
  });
  if (lastHeartbeat && now.getTime() - lastHeartbeat.createdAt.getTime() > outageThresholdMs) {
    await notifyAdministrators({
      title: "Possible API outage detected",
      message: "The API recorded no service heartbeat for more than 15 minutes. Service or database availability may have been interrupted. Review server logs.",
      key: `api-gap:${lastHeartbeat.id}`,
      database,
    });
  }
  const since = lastHeartbeat
    ? new Date(lastHeartbeat.createdAt.getTime() - intervalMs)
    : new Date(now.getTime() - intervalMs);
  await alertForAdminAudit(database, now, since);
  await alertForOperationalFailures(database, now);
  await sendAdminDailySummary(database, now);
  await checkStaffNotifications(database, now, since);
  await database.auditTrail.create({
    data: { action: "API_HEARTBEAT", entityType: "SERVICE", entityId: "e-opd-api" },
  });
}

export function startAdminNotificationScheduler() {
  const check = async () => {
    if (running) return;
    running = true;
    try {
      await runHospitalSystemTask(() => checkAdminNotifications());
    } catch (error) {
      console.error("Unable to check administrator notifications.", error);
    } finally {
      running = false;
    }
  };
  void check();
  const timer = setInterval(() => void check(), intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
