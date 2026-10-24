import { api } from "./api.js";

export async function getDoctorSpecializations() {
  return (await api.get("/doctors/specializations")).data.specializations;
}

export async function addDoctorSpecialization(name) {
  return (await api.post("/admin/specializations", { name })).data.specializations;
}

export async function removeDoctorSpecialization(name) {
  return (await api.delete(`/admin/specializations/${encodeURIComponent(name)}`)).data.specializations;
}
