import { api } from "./api.js";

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

export async function updateDoctorSchedule(scheduleId, schedule) {
  const response = await api.put(`/doctor/schedules/${scheduleId}`, schedule);
  return response.data.schedule;
}

export async function deactivateDoctorSchedule(scheduleId) {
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

export async function getDoctorPatients(filters = {}) {
  const response = await api.get("/doctor/patients", {
    params: filters,
  });
  return response.data.patients;
}

export async function cancelDoctorAppointment(appointmentId, reason) {
  const response = await api.patch(
    `/doctor/appointments/${appointmentId}/cancel`,
    { reason },
  );
  return response.data.appointment;
}
