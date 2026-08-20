import { api } from "./api.js";

export async function getStaffProfile() {
  const response = await api.get("/staff/profile");
  return response.data.profile;
}

export async function updateStaffProfile(profile) {
  const response = await api.put("/staff/profile", profile);
  return response.data.profile;
}

export async function getStaffDoctors() {
  const response = await api.get("/staff/doctors");
  return response.data.doctors;
}

export async function searchStaffPatients(search) {
  const response = await api.get("/staff/patients", {
    params: { search },
  });
  return response.data.patients;
}

export async function getStaffPatients(filters = {}) {
  const response = await api.get("/staff/patients", {
    params: filters,
  });
  return response.data.patients;
}

export async function registerWalkIn(details) {
  const response = await api.post("/staff/walk-ins", details);
  return response.data;
}

export async function getStaffAppointments(filters = {}) {
  const response = await api.get("/staff/appointments", {
    params: filters,
  });
  return response.data.appointments;
}

export async function processStaffAppointment(appointmentId, details) {
  const response = await api.patch(
    `/staff/appointments/${appointmentId}`,
    details,
  );
  return response.data.appointment;
}

export async function assignAppointmentQueue(appointmentId) {
  const response = await api.post(
    `/staff/appointments/${appointmentId}/queue`,
  );
  return response.data.queue;
}

export async function getQueueSessions(filters = {}) {
  const response = await api.get("/staff/queues", { params: filters });
  return response.data.sessions;
}

export async function updateQueueStatus(queueId, status) {
  const response = await api.patch(`/staff/queues/${queueId}/status`, {
    status,
  });
  return response.data.queue;
}

export async function updateQueueSessionStatus(sessionId, status) {
  const response = await api.patch(
    `/staff/queue-sessions/${sessionId}/status`,
    { status },
  );
  return response.data.session;
}

export async function createPriorityRequest(queueEntryId, category) {
  const response = await api.post("/staff/priority-requests", {
    queueEntryId,
    category,
  });
  return response.data.request;
}

export async function getPriorityRequests(filters = {}) {
  const response = await api.get("/staff/priority-requests", {
    params: filters,
  });
  return response.data.requests;
}

export async function verifyPriorityRequest(requestId, details) {
  const response = await api.patch(
    `/staff/priority-requests/${requestId}/verify`,
    details,
  );
  return response.data.request;
}

export async function getStaffPriceRules() {
  const response = await api.get("/staff/price-rules");
  return response.data.priceRules;
}

export async function getStaffPayments(filters = {}) {
  const response = await api.get("/staff/payments", {
    params: filters,
  });
  return response.data.payments;
}

export async function saveStaffPayment(appointmentId, payment) {
  const response = await api.post(
    `/staff/appointments/${appointmentId}/payment`,
    payment,
  );
  return response.data.payment;
}

export async function verifyStaffPayment(paymentId, details) {
  const response = await api.patch(
    `/staff/payments/${paymentId}/verify`,
    details,
  );
  return response.data.payment;
}
