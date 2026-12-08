import { api } from "./api.js";
import { withUnbilledConsultations } from "../utils/payments.js";

export async function getDoctorModuleProfile() {
  const response = await api.get("/doctor/profile");
  return response.data.profile;
}

export async function updateDoctorModuleProfile(profile) {
  const response = await api.put("/doctor/profile", profile);
  return response.data.profile;
}

export async function getDoctorSchedules() {
  const response = await api.get("/doctor/schedules");
  return response.data.schedules;
}

export async function createDoctorSchedule(schedule) {
  const response = await api.post("/doctor/schedules", schedule);
  return response.data.schedule;
}

export async function createDoctorSchedulesBatch(schedules, { replacementToken } = {}) {
  const response = await api.post("/doctor/schedules/batch", {
    schedules,
    ...(replacementToken ? { replacementToken } : {}),
  });
  return response.data.schedules;
}

export async function updateDoctorSchedule(scheduleId, schedule) {
  const response = await api.put(`/doctor/schedules/${scheduleId}`, schedule);
  return response.data.schedule;
}

export async function deleteDoctorSchedule(scheduleId) {
  const response = await api.delete(`/doctor/schedules/${scheduleId}`);
  return response.data.schedule;
}

export async function getDoctorUnavailability() {
  const response = await api.get("/doctor/unavailability");
  return response.data.unavailability;
}

export async function addDoctorUnavailability(period) {
  const response = await api.post("/doctor/unavailability", period);
  return response.data;
}

export async function removeDoctorUnavailability(exceptionId) {
  const response = await api.delete(
    `/doctor/unavailability/${exceptionId}`,
  );
  return response.data;
}

export async function getDoctorAppointments(filters = {}) {
  const response = await api.get("/doctor/appointments", {
    params: filters,
  });
  return response.data;
}

export async function getAppointmentPatient(appointmentId, { signal } = {}) {
  const response = await api.get(`/doctor/appointments/${appointmentId}/patient`, { signal });
  return response.data.patient;
}

export async function getSecretaryQueueDisplay({ signal } = {}) {
  const response = await api.get("/doctor/queue-display", { signal, timeout: 8000 });
  return response.data.display;
}

export async function getDoctorPatients(filters = {}, { signal, pwaBypass } = {}) {
  const response = await api.get("/doctor/patients", {
    params: filters, signal, pwaBypass,
  });
  return filters.pageSize ? response.data : response.data.patients;
}

export async function getDoctorPatientSummary() {
  const response = await api.get("/doctor/patients", { params: { records: "COMPLETED", summary: "true" } });
  return response.data;
}

export async function archiveDoctorPatient(patientId, reason) {
  const response = await api.post(`/doctor/patients/${patientId}/archive`, {
    reason,
  });
  return response.data.archive;
}

export async function restoreDoctorPatient(patientId) {
  const response = await api.post(`/doctor/patients/${patientId}/restore`);
  return response.data;
}

export async function getSecretaryMedicalRequests(filters = {}) {
  const response = await api.get("/doctor/medical-requests", {
    params: filters,
  });
  return response.data;
}

export async function getDoctorMedicalRequests(filters = {}) {
  const response = await api.get("/doctor/medical-requests", {
    params: filters,
  });
  return response.data;
}

export async function reviewSecretaryMedicalRequest(requestId, details) {
  const response = await api.patch(
    `/doctor/medical-requests/${requestId}`,
    details,
  );
  return response.data.request;
}

export async function fulfillSecretaryMedicalRequest(requestId, action, details = {}) {
  const response = await api.patch(
    `/doctor/medical-requests/${encodeURIComponent(requestId)}/fulfill`,
    { ...details, action },
  );
  return response.data.request;
}

export async function getSecretaryMedicalRequestDocument(requestId) {
  const response = await api.get(`/doctor/medical-requests/${encodeURIComponent(requestId)}/document`, {
    responseType: "blob",
  });
  return response.data;
}

export async function uploadDoctorMedicalRequestDocument(
  requestId,
  file,
  metadata,
  onProgress,
) {
  const formData = new FormData();
  formData.append("document", file);
  if (metadata?.issueDate) {
    formData.append("issueDate", metadata.issueDate);
  }
  if (metadata?.validUntil) {
    formData.append("validUntil", metadata.validUntil);
  }

  const response = await api.post(
    `/doctor/medical-requests/${requestId}/document`,
    formData,
    {
      headers: {
        "Content-Type": "multipart/form-data",
      },
      timeout: 120000,
      onUploadProgress: (event) => {
        if (!onProgress) return;

        const ratio = event.total
          ? event.loaded / event.total
          : event.progress;
        if (typeof ratio === "number") {
          onProgress(Math.min(100, Math.round(ratio * 100)));
        }
      },
    },
  );
  return response.data.request;
}

export async function removeDoctorMedicalRequestDocument(requestId) {
  const response = await api.delete(
    `/doctor/medical-requests/${requestId}/document`,
  );
  return response.data.request;
}

export async function releaseDoctorMedicalRequest(requestId) {
  const response = await api.patch(
    `/doctor/medical-requests/${requestId}/release`,
  );
  return response.data.request;
}

export async function getSecretaryPayments(filters = {}) {
  const response = await api.get("/doctor/payments", {
    params: filters,
  });
  return withUnbilledConsultations(response.data.payments, response.data.unbilledAppointments);
}

export async function getSecretaryPaymentHistory(filters = {}) {
  const response = await api.get("/doctor/payments/history", { params: filters });
  return response.data;
}

export async function getSecretaryCheckoutExceptions(cursor) {
  const response = await api.get("/doctor/payments/reconciliation", {
    params: cursor ? { cursor } : {},
  });
  return response.data;
}

export async function reviewSecretaryCheckoutException(checkoutId, note, checkoutSessionId) {
  const response = await api.patch(
    `/doctor/payments/reconciliation/${checkoutId}/review`,
    { note, checkoutSessionId },
  );
  return response.data;
}

export async function getDoctorPriceRules() {
  const response = await api.get("/doctor/price-rules");
  return response.data.priceRules;
}

export async function getManagedDoctorPriceRules() {
  const response = await api.get("/doctor/managed-price-rules");
  return response.data;
}

export async function createManagedDoctorPriceRule(priceRule) {
  const response = await api.post("/doctor/managed-price-rules", priceRule);
  return response.data.priceRule;
}

export async function updateManagedDoctorPriceRule(priceRuleId, priceRule) {
  const response = await api.put(`/doctor/managed-price-rules/${priceRuleId}`, priceRule);
  return response.data.priceRule;
}

export async function removeManagedDoctorPriceRule(priceRuleId) {
  await api.delete(`/doctor/managed-price-rules/${priceRuleId}`);
}

export async function removeManagedDoctorPriceTemplate(code) {
  await api.delete(`/doctor/managed-price-rules/templates/${encodeURIComponent(code)}`);
}

export async function saveSecretaryPayment(appointmentId, payment) {
  const response = await api.post(
    `/doctor/appointments/${appointmentId}/payment`,
    payment,
  );
  return response.data.payment;
}

export async function saveSecretaryMedicalRequestPayment(requestId, payment) {
  const response = await api.post(
    `/doctor/medical-requests/${requestId}/payment`,
    payment,
  );
  return response.data.payment;
}

export async function verifySecretaryPayment(paymentId, details) {
  const response = await api.patch(
    `/doctor/payments/${paymentId}/verify`,
    details,
  );
  return response.data.payment;
}

export async function generateSecretaryPaymentQr(paymentId) {
  const response = await api.post(`/doctor/payments/${paymentId}/qr`);
  return response.data;
}

export async function getSecretaryPaymentQrStatus(paymentId) {
  const response = await api.get(`/doctor/payments/${paymentId}/qr`);
  return response.data;
}

export async function updateSecretaryQueueStatus(queueId, status, { confirmAbsence = false } = {}) {
  const response = await api.patch(`/doctor/queues/${queueId}/status`, {
    status,
    ...(confirmAbsence && { confirmAbsence: true }),
  });
  const { queue, offlinePending } = response.data;
  return offlinePending ? { ...queue, offlinePending } : queue;
}

export async function updateSecretaryQueueSessionStatus(sessionId, status) {
  const response = await api.patch(
    `/doctor/queue-sessions/${sessionId}/status`,
    { status },
  );
  return response.data.session;
}

export async function updateSecretaryPriorityInterval(priorityInterval, expectedPriorityInterval) {
  const response = await api.patch("/doctor/queue-priority-settings", { priorityInterval, expectedPriorityInterval });
  return response.data;
}

export async function autoAssignSecretaryQueues(date) {
  const response = await api.post("/doctor/queues/auto-assign", { date });
  return response.data.assignedAppointments;
}

export async function createSecretaryPriorityRequest(queueEntryId, category) {
  const response = await api.post("/doctor/priority-requests", {
    queueEntryId,
    category,
  });
  return response.data.request;
}

export async function getSecretaryPriorityRequests(filters = {}) {
  const response = await api.get("/doctor/priority-requests", {
    params: filters,
  });
  return response.data.requests;
}

export async function verifySecretaryPriorityRequest(requestId, details) {
  const response = await api.patch(
    `/doctor/priority-requests/${requestId}/verify`,
    details,
  );
  return response.data.request;
}

export async function notifySecretaryQueuePatient(queueId, noticeType) {
  const response = await api.post(`/doctor/queues/${queueId}/notify`, {
    noticeType,
  });
  return response.data;
}

export async function assignSecretaryAppointmentQueue(appointmentId) {
  const response = await api.post(`/doctor/appointments/${appointmentId}/queue`);
  return response.data.appointment;
}

export async function callSecretaryAppointmentPatient(appointmentId) {
  const response = await api.post(`/doctor/appointments/${appointmentId}/call`);
  return response.data.appointment;
}

export async function saveDoctorAppointmentDiagnosis(appointmentId, diagnosis, { finishConsultation = false } = {}) {
  const response = await api.patch(
    `/doctor/appointments/${appointmentId}/diagnosis`,
    { diagnosis, ...(finishConsultation ? { finishConsultation: true } : {}) },
  );
  return response.data.appointment;
}

export async function markDoctorAppointmentNoShow(appointmentId) {
  const response = await api.patch(`/doctor/appointments/${appointmentId}/no-show`);
  return response.data.appointment;
}

export async function finishDoctorAppointmentConsultation(appointmentId) {
  const response = await api.patch(`/doctor/appointments/${appointmentId}/diagnosis`, { finishConsultation: true });
  return response.data.appointment;
}

export async function completeOfflineDoctorConsultation(appointmentId, diagnosis) {
  const response = await api.post(`/doctor/appointments/${appointmentId}/offline-completion`,
    diagnosis === undefined ? {} : { diagnosis });
  return response.data.appointment;
}

export async function cancelDoctorAppointmentsByDate(details) {
  const response = await api.post("/doctor/appointment-cancellations", details);
  return response.data;
}

export async function registerSecretaryWalkIn(details) {
  const response = await api.post("/doctor/walk-ins", details);
  return response.data;
}

/* `signal` is optional so the existing callers are unaffected; the live search
   dropdown passes one so a superseded keystroke can be cancelled. */
export async function searchSecretaryWalkInPatients(search, { signal } = {}) {
  const response = await api.get("/doctor/walk-in-patients", {
    params: { search },
    signal,
  });
  return response.data.patients;
}
