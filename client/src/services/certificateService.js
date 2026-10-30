import { api } from "./api.js";

export async function getCertificatePatients({ search = "", page = 1, signal } = {}) {
  const response = await api.get("/doctor/certificates/patients", {
    params: { search, page, pageSize: 20 },
    signal,
  });
  return response.data;
}

export async function startMedicalCertificate(details) {
  const response = await api.post("/doctor/certificates", details);
  return response.data;
}

function certificatePath(certificateId) {
  return `/doctor/certificates/${encodeURIComponent(certificateId)}`;
}

export async function getMedicalCertificates({ status = "DRAFT", search = "", signal } = {}) {
  const response = await api.get("/doctor/certificates", { params: { status, search }, signal });
  return response.data;
}

export async function createCertificateFromRequest(requestId) {
  const response = await api.post(`/doctor/certificates/from-request/${encodeURIComponent(requestId)}`);
  return response.data;
}

export async function previewUnsavedCertificate(details) {
  const response = await api.post("/doctor/certificates/preview", details, { responseType: "blob" });
  return response.data;
}

export async function releaseMedicalCertificate(certificateId) {
  const response = await api.patch(`${certificatePath(certificateId)}/release`);
  return response.data;
}

export async function getMedicalCertificateDocument(certificateId) {
  const response = await api.get(`${certificatePath(certificateId)}/document`, { responseType: "blob" });
  return response.data;
}

export async function getDoctorSignature() {
  const response = await api.get("/doctor/profile/signature");
  return response.data;
}

export async function uploadDoctorSignature(file) {
  const form = new FormData();
  form.append("signature", file);
  const response = await api.put("/doctor/profile/signature", form, { headers: { "Content-Type": "multipart/form-data" } });
  return response.data;
}

export async function removeDoctorSignature() {
  const response = await api.delete("/doctor/profile/signature");
  return response.data;
}

export async function getMedicalCertificate(requestId) {
  const response = await api.get(certificatePath(requestId));
  return response.data;
}

export async function saveMedicalCertificateDraft(requestId, draft, revision) {
  const response = await api.put(certificatePath(requestId), { draft, revision });
  return response.data;
}

export async function deleteMedicalCertificateDraft(certificateId, revision) {
  const response = await api.delete(certificatePath(certificateId), { data: { revision } });
  return response.data;
}

export async function previewMedicalCertificate(requestId, draft) {
  const response = await api.post(
    `${certificatePath(requestId)}/preview`,
    { draft },
    { responseType: "blob" },
  );
  return response.data;
}

export async function finalizeMedicalCertificate(requestId, draft, revision) {
  const response = await api.post(`${certificatePath(requestId)}/finalize`, {
    draft,
    revision,
    confirmed: true,
  });
  return response.data;
}
