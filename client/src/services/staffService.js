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
