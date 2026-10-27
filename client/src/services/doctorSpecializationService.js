import { api } from "./api.js";

export async function getDoctorSpecializations() {
  return (await getDoctorSpecializationCatalog()).specializations;
}

export async function getDoctorSpecializationCatalog() {
  const { data } = await api.get("/doctors/specializations");
  return { specializations: data.specializations, subSpecializations: data.subSpecializations ?? {} };
}

export async function addDoctorSpecialization(name) {
  return (await api.post("/admin/specializations", { name })).data;
}

export async function removeDoctorSpecialization(name) {
  return (await api.delete(`/admin/specializations/${encodeURIComponent(name)}`)).data;
}

export async function addDoctorSubSpecialization(specialization, name) {
  return (await api.post(`/admin/specializations/${encodeURIComponent(specialization)}/sub-specializations`, { name })).data;
}

export async function removeDoctorSubSpecialization(specialization, name) {
  return (await api.delete(`/admin/specializations/${encodeURIComponent(specialization)}/sub-specializations/${encodeURIComponent(name)}`)).data;
}
