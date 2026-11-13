import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { recoverSecretaryPriorityNotifications } from "./staffNotificationService.js";

function visibleInbox(userId) {
  return { userId, channel: "IN_APP", dismissedAt: null };
}

function serializeNotification(notification) {
  return {
    id: notification.id,
    type: notification.type,
    channel: notification.channel,
    status: notification.status,
    title: notification.title,
    message: notification.message,
    readAt: notification.readAt?.toISOString() ?? null,
    createdAt: notification.createdAt.toISOString(),
    appointmentId: notification.appointmentId,
    queueEntryId: notification.queueEntryId,
    medicalRequestId: notification.medicalRequestId,
  };
}

export async function listUserNotifications(userId, unreadOnly) {
  await recoverSecretaryPriorityNotifications(prisma, userId);
  const inbox = visibleInbox(userId);
  const [notifications, unreadCount, readNotification] = await Promise.all([
    prisma.notification.findMany({
      where: {
        ...inbox,
        readAt: unreadOnly ? null : undefined,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
    }),
    prisma.notification.count({
      where: { ...inbox, readAt: null },
    }),
    prisma.notification.findFirst({
      where: { ...inbox, readAt: { not: null } },
      select: { id: true },
    }),
  ]);

  return {
    notifications: notifications.map(serializeNotification),
    unreadCount,
    hasReadNotifications: Boolean(readNotification),
  };
}

export async function markNotificationRead(userId, notificationId) {
  const where = { id: notificationId, ...visibleInbox(userId) };
  const [updated] = await prisma.notification.updateManyAndReturn({
    where: { ...where, readAt: null },
    data: { readAt: new Date() },
  });
  const notification = updated ?? await prisma.notification.findFirst({ where });
  if (!notification) {
    throw new AppError("Notification not found.", 404);
  }
  return serializeNotification(notification);
}

export async function markAllNotificationsRead(userId) {
  const result = await prisma.notification.updateMany({
    where: { ...visibleInbox(userId), readAt: null },
    data: { readAt: new Date() },
  });
  return result.count;
}

export async function dismissReadNotifications(userId) {
  const result = await prisma.notification.updateMany({
    where: { ...visibleInbox(userId), readAt: { not: null } },
    data: { dismissedAt: new Date() },
  });
  return result.count;
}
