import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";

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
  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: {
        userId,
        channel: "IN_APP",
        readAt: unreadOnly ? null : undefined,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
    }),
    prisma.notification.count({
      where: { userId, channel: "IN_APP", readAt: null },
    }),
  ]);

  return {
    notifications: notifications.map(serializeNotification),
    unreadCount,
  };
}

export async function markNotificationRead(userId, notificationId) {
  const notification = await prisma.notification.findFirst({
    where: { id: notificationId, userId, channel: "IN_APP" },
  });
  if (!notification) {
    throw new AppError("Notification not found.", 404);
  }
  const updated = await prisma.notification.update({
    where: { id: notificationId },
    data: { readAt: notification.readAt ?? new Date() },
  });
  return serializeNotification(updated);
}

export async function markAllNotificationsRead(userId) {
  const result = await prisma.notification.updateMany({
    where: { userId, channel: "IN_APP", readAt: null },
    data: { readAt: new Date() },
  });
  return result.count;
}
