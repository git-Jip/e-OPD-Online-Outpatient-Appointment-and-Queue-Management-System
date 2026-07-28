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

export async function getPayments(filters = {}) {
  const response = await api.get("/staff/payments", { params: filters });
  return response.data.payments;
}

export async function savePayment(appointmentId, payment) {
  const response = await api.post(
    `/staff/appointments/${appointmentId}/payment`,
    payment,
  );
  return response.data.payment;
}

export async function verifyPayment(paymentId, details) {
  const response = await api.patch(
    `/staff/payments/${paymentId}/verify`,
    details,
  );
  return response.data.payment;
}

export async function getReports() {
  const response = await api.get("/staff/reports");
  return response.data.reports;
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
