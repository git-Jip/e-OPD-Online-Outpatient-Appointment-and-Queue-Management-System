import { api } from "./api.js";
import { isPwaConnectionAvailable } from "./pwaActivity.js";
import { getPwaCachedResponse, isPwaOfflineMode, savePwaOfflineSignature } from "./pwaOffline/index.js";
import { offlineError } from "./pwaOffline/policy.js";
import { CUSTOM_CERTIFICATE_TEMPLATE } from "../../../shared/certificateBody.js";

function certificateOptions(template, options = {}) {
  return template === CUSTOM_CERTIFICATE_TEMPLATE ? { ...options, pwaBypass: true } : options;
}

async function localPdf(editor, draft, { preview = true } = {}) {
  if ((draft ?? editor.draft)?.template === CUSTOM_CERTIFICATE_TEMPLATE) {
    throw offlineError("Reconnect to view the formatted certificate.");
  }
  const { loadOfflineCertificateLogo, renderOfflineCertificatePdf } = await import("../components/medical/offlineCertificatePdf.js");
  return renderOfflineCertificatePdf({
    context: editor.context,
    draft: draft ?? editor.draft,
    signature: editor.signature,
    certificateNumber: editor.versions?.[0]?.certificateNumber ?? "",
    preview,
    logoDataUrl: await loadOfflineCertificateLogo(),
  });
}

async function pdfRequest(online, offline, template) {
  if (template === CUSTOM_CERTIFICATE_TEMPLATE) return online();
  if (isPwaOfflineMode()) return offline();
  try { return await online(); }
  catch (error) {
    // The API connectivity check may first discover an outage in this request.
    if (isPwaOfflineMode()) return offline();
    throw error;
  }
}

export async function getCertificatePatients({ search = "", page = 1, signal } = {}) {
  const response = await api.get("/doctor/certificates/patients", {
    params: { search, page, pageSize: 20 },
    signal,
  });
  return response.data;
}

export async function startMedicalCertificate(details) {
  const response = await api.post("/doctor/certificates", details, certificateOptions(details.template));
  return response.data;
}

function certificatePath(certificateId) {
  return `/doctor/certificates/${encodeURIComponent(certificateId)}`;
}

export async function getMedicalCertificates({ status = "DRAFT", search = "", page = 1, pageSize = 10, signal } = {}) {
  const archived = status === "ARCHIVED";
  if (archived && !isPwaConnectionAvailable()) {
    throw offlineError("Reconnect to view archived certificates.");
  }
  const response = await api.get("/doctor/certificates", {
    params: { status, search, page, pageSize }, signal, pwaBypass: archived,
  });
  return response.data;
}

export async function createCertificateFromRequest(requestId, template) {
  const response = await api.post(`/doctor/certificates/from-request/${encodeURIComponent(requestId)}`,
    { template }, certificateOptions(template));
  return response.data;
}

export async function previewUnsavedCertificate(details) {
  const template = details.draft?.template;
  return pdfRequest(async () => {
    const response = await api.post("/doctor/certificates/preview", details, certificateOptions(template, { responseType: "blob" }));
    return response.data;
  }, async () => {
    const result = await getPwaCachedResponse({ url: "/doctor/certificates/patients", params: { patientId: details.patientId } });
    const patient = result?.patients?.find((item) => item.id === details.patientId);
    const visit = patient?.visits?.find((item) => item.id === details.appointmentId);
    if (!patient || !result.doctor || (details.appointmentId && !visit)) throw new Error("Select a patient and visit saved on this device.");
    return localPdf({ context: {
      ...details, patientName: patient.name, dateOfBirth: patient.dateOfBirth,
      consultationDate: visit?.appointmentDate ?? "", doctorName: result.doctor.name,
      licenseNumber: result.doctor.licenseNumber, specialization: result.doctor.specialization,
      subSpecialization: result.doctor.subSpecialization,
    }, signature: result.signature }, details.draft);
  }, template);
}

export async function releaseMedicalCertificate(certificateId) {
  const response = await api.patch(`${certificatePath(certificateId)}/release`);
  return response.data;
}

export async function getMedicalCertificateDocument(certificateId) {
  return pdfRequest(async () => {
    const response = await api.get(`${certificatePath(certificateId)}/document`, { responseType: "blob" });
    return response.data;
  }, async () => {
    const editor = await getPwaCachedResponse({ url: certificatePath(certificateId) });
    // Regenerating a previously issued document would omit its immutable QR and
    // could misrepresent it. Only locally prepared, unsynced copies are rendered.
    if (!editor?.offlinePending || editor.status !== "READY_FOR_RELEASE") {
      throw new Error("This certificate copy is available when you reconnect.");
    }
    return localPdf(editor, null, { preview: false });
  });
}

export async function getDoctorSignature() {
  const response = await api.get("/doctor/profile/signature");
  return response.data;
}

export async function uploadDoctorSignature(file) {
  if (isPwaOfflineMode()) {
    if (file?.type !== "image/png" || file.size > 2 * 1024 * 1024) throw new Error("Draw and save your signature again.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return savePwaOfflineSignature(`data:image/png;base64,${btoa(binary)}`);
  }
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
  const response = await api.put(certificatePath(requestId), { draft, revision }, certificateOptions(draft.template));
  return response.data;
}

export async function changeMedicalCertificateLayout(certificateId, template, revision) {
  const response = await api.patch(`${certificatePath(certificateId)}/layout`, { template, revision }, { pwaBypass: true });
  return response.data;
}

export async function deleteMedicalCertificateDraft(certificateId, revision) {
  const response = await api.delete(certificatePath(certificateId), { data: { revision } });
  return response.data;
}

export async function archiveMedicalCertificate(certificateId) {
  if (!isPwaConnectionAvailable()) throw offlineError("Reconnect to archive certificates.");
  const response = await api.post(`${certificatePath(certificateId)}/archive`, null, { pwaBypass: true });
  return response.data;
}

export async function restoreMedicalCertificate(certificateId) {
  if (!isPwaConnectionAvailable()) throw offlineError("Reconnect to restore certificates.");
  const response = await api.post(`${certificatePath(certificateId)}/restore`, null, { pwaBypass: true });
  return response.data;
}

export async function previewMedicalCertificate(requestId, draft) {
  return pdfRequest(async () => {
    const response = await api.post(
      `${certificatePath(requestId)}/preview`,
      { draft },
      certificateOptions(draft.template, { responseType: "blob" }),
    );
    return response.data;
  }, async () => {
    const editor = await getPwaCachedResponse({ url: certificatePath(requestId) });
    if (editor.status === "ISSUED") throw new Error("The original issued certificate is available when you reconnect.");
    return localPdf(editor, draft);
  }, draft.template);
}

export async function finalizeMedicalCertificate(requestId, draft, revision) {
  const response = await api.post(`${certificatePath(requestId)}/finalize`, {
    draft,
    revision,
    confirmed: true,
  }, certificateOptions(draft.template));
  return response.data;
}
