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

export async function deleteReadNotifications() {
  const response = await api.delete("/notifications/read");
  return response.data.deletedCount;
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

export async function downloadReportPreview(report, format) {
  let response;
  try {
    response = await api.post("/staff/reports/export", { token: report.exportToken, format }, { responseType: "blob" });
  } catch (error) {
    if (error.response?.data instanceof Blob) {
      try { error.response.data = JSON.parse(await error.response.data.text()); } catch { /* Keep the original download error. */ }
    }
    throw error;
  }
  const channel = report.filters.channel && report.filters.channel !== "ALL" ? `-${report.filters.channel.toLowerCase()}` : "";
  const stamp = report.generatedAt.replace(/[:.]/gu, "-");
  const url = URL.createObjectURL(response.data);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${report.type.toLowerCase()}${channel}-${stamp}.${format.toLowerCase()}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function archiveReport(reportId) {
  const response = await api.post(`/staff/reports/${reportId}/archive`);
  return response.data.report;
}

export async function restoreReport(reportId) {
  const response = await api.post(`/staff/reports/${reportId}/restore`);
  return response.data.report;
}

export async function deleteReport(reportId) {
  const response = await api.delete(`/staff/reports/${reportId}`);
  return response.data;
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
