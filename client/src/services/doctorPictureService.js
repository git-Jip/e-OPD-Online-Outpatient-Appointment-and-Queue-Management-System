import { api } from "./api.js";

export async function getDoctorPicture(picture, signal) {
  const response = await api.get(`/doctors/${picture.doctorId}/picture`, {
    params: { revision: picture.revision }, signal,
  });
  return response.data;
}

export async function getMyDoctorPicture() {
  const response = await api.get("/doctor/profile/picture");
  return response.data;
}

export async function saveMyDoctorPicture(file, revision) {
  const form = new FormData();
  form.append("picture", file);
  const response = await api.put("/doctor/profile/picture", form, {
    headers: { "Content-Type": "multipart/form-data", "X-Picture-Revision": String(revision) },
    timeout: 60000,
  });
  return response.data;
}

export async function removeMyDoctorPicture(revision) {
  const response = await api.delete("/doctor/profile/picture", {
    headers: { "X-Picture-Revision": String(revision) },
  });
  return response.data;
}
