import { api } from "./api.js";

export async function getNotifications(unreadOnly = false) {
  const response = await api.get("/notifications", {
    params: unreadOnly ? { unreadOnly: "true" } : {},
  });
  return response.data;
}

export async function markNotificationRead(notificationId) {
  const response = await api.patch(`/notifications/${notificationId}/read`);
  return response.data.notification;
}

export async function markAllNotificationsRead() {
  const response = await api.patch("/notifications/read-all");
  return response.data.updatedCount;
}

export async function getReports() {
  const response = await api.get("/staff/reports");
  return response.data.reports;
}

export async function getReportsPage(filters = {}) {
  const response = await api.get("/staff/reports", { params: filters });
  return response.data;
}

export async function generateReport(details) {
  const response = await api.post("/staff/reports", details);
  return response.data.report;
}

export async function downloadReport(report) {
  const response = await api.get(`/staff/reports/${report.id}/download`, {
    responseType: "blob",
  });
  const url = URL.createObjectURL(response.data);
  const link = document.createElement("a");
  link.href = url;
  link.download = report.fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
