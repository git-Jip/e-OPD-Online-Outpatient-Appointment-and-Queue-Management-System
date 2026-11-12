import { z } from "zod";
import { auditSensitiveAccess, requestAuditContext, writeAuditTrail } from "../services/auditService.js";
import { certificateForLegacyRequest, changeMedicalCertificateArchive, changeMedicalCertificateLayout, createMedicalCertificateFromRequest, deleteMedicalCertificateDraft, finishMedicalCertificate, getMedicalCertificateDocument, getMedicalCertificateEditor, listMedicalCertificatePatients, listMedicalCertificates, previewMedicalCertificate, previewUnsavedMedicalCertificate, releaseMedicalCertificate, saveMedicalCertificateDraft, startMedicalCertificate, verifyMedicalCertificate } from "../services/medicalCertificateService.js";
const idOf = req => z.string().uuid().parse(req.params.id);
const pdf = (res, bytes, fileName = "medical-certificate-preview.pdf") => res.type("application/pdf").set("Content-Disposition", `inline; filename="${fileName}"`).send(bytes);
export async function getCertificateVisits(req, res) { res.json(await listMedicalCertificatePatients(req.auth.userId, req.query)); }
export async function getCertificates(req, res) { res.json(await listMedicalCertificates(req.auth.userId, req.query)); }
export async function createCertificate(req, res) { res.status(201).json(await startMedicalCertificate(req.auth.userId, req.body, { ipAddress: req.ip, userAgent: req.get("user-agent") })); }
export async function fromRequest(req, res) {
  res.status(201).json(await createMedicalCertificateFromRequest(req.auth.userId, idOf(req), req.body?.template));
}
export async function getCertificateEditor(req, res) {
  const id = idOf(req);
  const result = await getMedicalCertificateEditor(req.auth.userId, id);
  await auditSensitiveAccess(req, "MEDICAL_CERTIFICATE", [id]);
  res.json(result);
}
export async function saveCertificateDraft(req, res) { res.json(await saveMedicalCertificateDraft(req.auth.userId, idOf(req), req.body)); }
export async function changeCertificateLayout(req, res) {
  res.json(await changeMedicalCertificateLayout(req.auth.userId, idOf(req), req.body, requestAuditContext(req)));
}
export async function deleteCertificateDraft(req, res) { res.json(await deleteMedicalCertificateDraft(req.auth.userId, idOf(req), req.body, { ipAddress: req.ip, userAgent: req.get("user-agent") })); }
export async function archiveCertificate(req, res) { res.json(await changeMedicalCertificateArchive(req.auth.userId, idOf(req), true, { ipAddress: req.ip, userAgent: req.get("user-agent") })); }
export async function restoreCertificate(req, res) { res.json(await changeMedicalCertificateArchive(req.auth.userId, idOf(req), false, { ipAddress: req.ip, userAgent: req.get("user-agent") })); }
export async function previewCertificate(req, res) { pdf(res, await previewMedicalCertificate(req.auth.userId, idOf(req), req.body)); }
export async function previewUnsavedCertificate(req, res) { pdf(res, await previewUnsavedMedicalCertificate(req.auth.userId, req.body)); }
export async function finishCertificate(req, res) { res.status(201).json(await finishMedicalCertificate(req.auth.userId, idOf(req), req.body)); }
export async function releaseCertificate(req, res) { res.json(await releaseMedicalCertificate(req.auth.userId, idOf(req))); }
export async function certificateDocument(req, res) {
  const id = idOf(req);
  const document = await getMedicalCertificateDocument(req.auth.userId, id);
  await writeAuditTrail({ ...requestAuditContext(req), action: "MEDICAL_CERTIFICATE_DOWNLOAD_STARTED", entityType: "MEDICAL_CERTIFICATE", entityId: id });
  res.type(document.mimeType).set("Content-Disposition", `inline; filename="${document.fileName.replace(/[^a-zA-Z0-9._-]/g, "_")}"`).send(document.body);
}
export async function verifyCertificate(req, res) { res.json(await verifyMedicalCertificate(req.params.token)); }
export async function legacyCertificateEditor(req, res) {
  const id = await certificateForLegacyRequest(req.auth.userId, idOf(req));
  const result = await getMedicalCertificateEditor(req.auth.userId, id);
  await auditSensitiveAccess(req, "MEDICAL_CERTIFICATE", [id]);
  res.json(result);
}
export async function legacySaveCertificate(req, res) { res.json(await saveMedicalCertificateDraft(req.auth.userId, await certificateForLegacyRequest(req.auth.userId, idOf(req)), req.body)); }
export async function legacyPreviewCertificate(req, res) { pdf(res, await previewMedicalCertificate(req.auth.userId, await certificateForLegacyRequest(req.auth.userId, idOf(req)), req.body)); }
export async function legacyFinishCertificate(req, res) { res.status(201).json(await finishMedicalCertificate(req.auth.userId, await certificateForLegacyRequest(req.auth.userId, idOf(req)), req.body)); }
