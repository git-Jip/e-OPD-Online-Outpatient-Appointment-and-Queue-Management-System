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

export async function processStaffAppointment(appointmentId, details) {
  const response = await api.patch(
    `/staff/appointments/${appointmentId}`,
    details,
  );
  return response.data.appointment;
}

export async function getStaffPayments(filters = {}) {
  const response = await api.get("/staff/payments", { params: filters });
  return response.data.payments;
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

export async function getRecordClaims(params = {}) {
  const response = await api.get("/staff/record-claims", { params });
  return response.data.claims;
}

export async function approveRecordClaim(claimId, details) {
  const response = await api.post(
    `/staff/record-claims/${claimId}/approve`,
    details,
  );
  return response.data.claim;
}

export async function rejectRecordClaim(claimId, details) {
  const response = await api.post(
    `/staff/record-claims/${claimId}/reject`,
    details,
  );
  return response.data.claim;
}

export async function getDuplicateFlags() {
  const response = await api.get("/staff/duplicate-flags");
  return response.data.flags;
}
