import { requestAuditContext } from "../services/auditService.js";
import { getDoctorSignature, removeDoctorSignature, saveDoctorSignature } from "../services/doctorSignatureService.js";

export async function getSignature(req, res) {
  res.set("Cache-Control", "private, no-store");
  res.json(await getDoctorSignature(req.auth.userId));
}

export async function saveSignature(req, res) {
  res.set("Cache-Control", "private, no-store");
  res.json(await saveDoctorSignature(requestAuditContext(req), req.file));
}

export async function removeSignature(req, res) {
  res.set("Cache-Control", "private, no-store");
  res.json(await removeDoctorSignature(requestAuditContext(req)));
}
