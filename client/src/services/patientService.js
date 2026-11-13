import { api } from "./api.js";

export async function getPatientProfile() {
  const response = await api.get("/patient/profile");
  return response.data.profile;
}

export async function updatePatientProfile(profile) {
  const response = await api.put("/patient/profile", profile);
  return response.data.profile;
}

export async function getDoctors() {
  const response = await api.get("/doctors");
  return response.data.doctors;
}

export async function getDoctorAvailability(doctorId, date) {
  const response = await api.get(`/doctors/${doctorId}/availability`, {
    params: { date },
  });
  return response.data;
}

export async function getDoctorMonthlyAvailability(doctorId, month) {
  const response = await api.get(`/doctors/${doctorId}/monthly-availability`, {
    params: { month },
  });
  return response.data;
}

export async function getAppointments() {
  const result = await getPatientBookingOverview();
  return result.appointments;
}

export async function getPatientBookingOverview() {
  const response = await api.get("/patient/appointments");
  return response.data;
}

export async function bookAppointment(details, priorityId) {
  let body = details;
  if (priorityId) {
    body = new FormData();
    for (const [key, value] of Object.entries(details)) {
      body.append(key, key === "concernSelections" ? JSON.stringify(value) : value);
    }
    body.append("priorityId", priorityId);
  }
  const response = await api.post("/patient/appointments", body, priorityId ? {
    headers: { "Content-Type": "multipart/form-data" }, timeout: 120000,
  } : undefined);
  return response.data.appointment;
}

export async function getDoctorConcernChoices(doctorId) {
  const response = await api.get(`/patient/doctors/${doctorId}/concerns`);
  return response.data.concerns;
}

export async function cancelAppointment(appointmentId) {
  const response = await api.patch(`/patient/appointments/${appointmentId}/cancel`);
  return response.data.appointment;
}

export async function getPatientQueue() {
  const response = await api.get("/patient/queue");
  return response.data.queues;
}

export async function getPatientPayments(filters = {}) {
  const response = await api.get("/patient/payments", { params: filters });
  return filters.page ? response.data : response.data.payments;
}

export async function submitPatientPayment(paymentId, details) {
  const response = await api.patch(`/patient/payments/${paymentId}/pay`, details);
  return response.data.payment;
}

export async function createPayMongoCheckout(paymentId) {
  const response = await api.post(`/patient/payments/${paymentId}/paymongo-checkout`);
  return response.data.checkout;
}

export async function syncOnlinePayment(paymentId, checkoutHistoryId) {
  const response = await api.post(
    `/patient/payments/${paymentId}/online-payment-sync`,
    checkoutHistoryId ? { checkoutHistoryId } : {},
  );
  return response.data.payment;
}

export async function getMedicalRequests() {
  const response = await api.get("/patient/medical-requests");
  return response.data.requests;
}

export async function getMedicalRequestVisits() {
  const response = await api.get("/patient/medical-request-visits");
  return response.data.visits;
}

export async function getMedicalRequestPriceRules(appointmentId = null) {
  const response = await api.get("/patient/medical-request-price-rules", {
    params: appointmentId ? { appointmentId } : {},
  });
  return response.data.priceRules;
}

export async function createMedicalRequest(details) {
  const response = await api.post("/patient/medical-requests", details);
  return response.data.request;
}

export async function cancelMedicalRequest(requestId) {
  const response = await api.patch(
    `/patient/medical-requests/${requestId}/cancel`,
  );
  return response.data.request;
}

export async function markMedicalRequestRead(requestId) {
  const response = await api.patch(
    `/patient/medical-requests/${requestId}/read`,
  );
  return response.data.request;
}

export async function deleteMailboxDocuments(requestIds) {
  const response = await api.delete("/patient/medical-requests/mailbox", { data: { requestIds } });
  return response.data;
}

export async function downloadMedicalRequestDocument(requestId) {
  const response = await api.get(`/patient/medical-requests/${requestId}/document`, {
    responseType: "blob",
  });
  return response.data;
}

export async function getRecordClaims() {
  const response = await api.get("/patient/record-claims");
  return response.data.claims;
}

export async function requestRecordClaimFromProfile(targetPatientId) {
  const response = await api.post("/patient/record-claims/from-profile",
    targetPatientId ? { targetPatientId } : {});
  return response.data.claim;
}

export async function createRecordClaim(profile, targetPatientId) {
  const response = await api.post("/patient/record-claims", {
    ...profile,
    targetPatientId,
  });
  return response.data.claim;
}

export async function getCurrentPatientAccountPairing() {
  const response = await api.get("/patient/account-pairings/current");
  return response.data.pairing;
}

export async function bindPatientAccountPairing(code) {
  const response = await api.post("/patient/account-pairings/bind", { code });
  return response.data;
}

export async function cancelPatientAccountPairing() {
  const response = await api.delete("/patient/account-pairings/current");
  return response.data.pairing;
}

export async function dismissRecordClaim(targetPatientId) {
  const response = await api.delete(
    `/patient/record-claims/${targetPatientId}`,
  );
  return response.data.claim;
}
