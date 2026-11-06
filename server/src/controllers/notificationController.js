import {
  notificationQuerySchema,
  operationIdSchema,
} from "../common/validators/operationsSchemas.js";
import {
  dismissReadNotifications,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../services/notificationService.js";

export async function getNotifications(req, res) {
  const query = notificationQuerySchema.parse(req.query);
  const result = await listUserNotifications(
    req.auth.userId,
    query.unreadOnly === "true",
  );
  res.json(result);
}

export async function readNotification(req, res) {
  const { id } = operationIdSchema.parse(req.params);
  const notification = await markNotificationRead(req.auth.userId, id);
  res.json({ message: "Notification marked as read.", notification });
}

export async function readAllNotifications(req, res) {
  const updatedCount = await markAllNotificationsRead(req.auth.userId);
  res.json({ message: "All notifications marked as read.", updatedCount });
}

export async function deleteReadNotifications(req, res) {
  const deletedCount = await dismissReadNotifications(req.auth.userId);
  res.json({ deletedCount });
}
