import { api } from "./api.js";

export async function getStaffProfile() {
  const response = await api.get("/staff/profile");
  return response.data.profile;
}

export async function updateStaffProfile(profile) {
  const response = await api.put("/staff/profile", profile);
  return response.data.profile;
}

export async function getStaffDoctors(query = {}) {
  const response = await api.get("/staff/doctors", { params: query });
  return response.data.doctors;
}

export async function getStaffDoctorConcerns(doctorId) {
  const response = await api.get(`/staff/doctors/${doctorId}/concerns`);
  return response.data.concerns;
}

export async function getStaffSchedules(query) {
  const response = await api.get("/staff/schedules", { params: query });
  return response.data;
}

export async function searchStaffPatients(search, { signal } = {}) {
  const response = await api.get("/staff/patients", {
    params: { search },
    signal,
  });
  return response.data.patients;
}

export async function getStaffPatients(filters = {}, { signal, pwaBypass } = {}) {
  const response = await api.get("/staff/patients", {
    params: filters, signal, pwaBypass,
  });
  return filters.pageSize ? response.data : response.data.patients;
}

export async function getStaffPatientSummary() {
  const response = await api.get("/staff/patients", { params: { summary: "true" } });
  return response.data;
}

export async function getStaffPatientAttendance(patientId, { signal } = {}) {
  const response = await api.get(`/staff/patients/${patientId}/attendance`, { signal });
  return response.data;
}

export async function correctStaffPatientNoShow(patientId, appointmentId, reason) {
  const response = await api.post(`/staff/patients/${patientId}/attendance/visits/${appointmentId}/correct`, { reason });
  return response.data;
}

export async function liftStaffPatientBookingRestriction(patientId, restrictionId, reason) {
  const response = await api.post(`/staff/patients/${patientId}/attendance/restrictions/${restrictionId}/lift`, { reason });
  return response.data;
}

export async function resendPatientInvitation(patientId, details = {}) {
  const response = await api.post(`/staff/patients/${patientId}/invitation/resend`, details);
  return response.data;
}

export async function archiveStaffPatient(patientId, reason) {
  const response = await api.post(`/staff/patients/${patientId}/archive`, {
    reason,
  });
  return response.data.archive;
}

export async function restoreStaffPatient(patientId) {
  const response = await api.post(`/staff/patients/${patientId}/restore`);
  return response.data;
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

export async function getStaffAppointmentsPage(filters = {}) {
  const response = await api.get("/staff/appointments", { params: filters });
  return response.data;
}

export async function getStaffQueueMonitor(filters = {}) {
  const response = await api.get("/staff/visit-monitor/queues", { params: filters });
  return response.data;
}

export async function getStaffVisitDates(filters = {}) {
  const response = await api.get("/staff/visit-monitor/dates", { params: filters });
  return response.data.dates;
}

export async function getStaffPayments(filters = {}) {
  const response = await api.get("/staff/payments", { params: filters });
  return response.data.payments;
}

export async function getStaffPaymentsPage(filters = {}) {
  const response = await api.get("/staff/payments", { params: filters });
  return response.data;
}

export async function verifyStaffPayment(paymentId, details) {
  const response = await api.patch(
    `/staff/payments/${paymentId}/verify`,
    details,
  );
  return response.data.payment;
}

export const getStaffMedicalRequestPayments = getStaffPayments;
export const verifyStaffMedicalRequestPayment = verifyStaffPayment;

export async function getDuplicateFlags() {
  const response = await api.get("/staff/duplicate-flags");
  return response.data.flags;
}

export async function getStaffRecordClaims(filters = {}) {
  const response = await api.get("/staff/record-claims", { params: filters });
  return response.data;
}

export async function getStaffRecordLinks(filters = {}) {
  const response = await api.get("/staff/record-links", { params: filters });
  return response.data;
}

export async function reviewStaffDuplicateFlag(flagId, details) {
  const response = await api.post(`/staff/duplicate-flags/${flagId}/review`, details);
  return response.data.item;
}

export async function getPatientPendingRecordClaims(patientId) {
  const response = await api.get(`/staff/patients/${patientId}/pending-record-claims`);
  return response.data.claims;
}

export async function issueStaffAccountPairing(patientId, { legacyClaimId, registrationProof, physicalIdChecked } = {}) {
  const response = await api.post(`/staff/patients/${patientId}/account-pairings`,
    {
      ...(legacyClaimId ? { legacyClaimId } : {}),
      ...(registrationProof ? { registrationProof } : {}),
      ...(physicalIdChecked ? { physicalIdChecked: true } : {}),
    });
  return response.data;
}

export async function getStaffAccountPairing(pairingId) {
  const response = await api.get(`/staff/account-pairings/${pairingId}`);
  return response.data;
}

export async function cancelStaffAccountPairing(pairingId) {
  const response = await api.delete(`/staff/account-pairings/${pairingId}`);
  return response.data;
}

export async function completeStaffAccountPairing(pairingId, details) {
  const response = await api.post(`/staff/account-pairings/${pairingId}/complete`, details);
  return response.data.connection;
}

export async function refusePatientPendingRecordClaim(patientId, claimId, reviewNote) {
  const response = await api.post(
    `/staff/patients/${patientId}/pending-record-claims/${claimId}/refuse`,
    { reviewNote },
  );
  return response.data.claim;
}

export async function escalatePatientPendingRecordClaim(patientId, claimId, reason) {
  const response = await api.post(
    `/staff/patients/${patientId}/pending-record-claims/${claimId}/escalate`,
    { reason },
  );
  return response.data;
}
