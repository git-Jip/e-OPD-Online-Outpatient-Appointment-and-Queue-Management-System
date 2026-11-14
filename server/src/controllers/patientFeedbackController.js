import * as feedback from "../services/patientFeedbackService.js";
import { auditSensitiveAccess, requestAuditContext } from "../services/auditService.js";

export async function getPatientFeedback(req, res) {
  res.json(await feedback.patientFeedbackState(req.auth.userId));
}
export async function submitPatientFeedback(req, res) {
  res.json(await feedback.submitPatientFeedback(requestAuditContext(req), req.body));
}
export async function dismissPatientFeedback(req, res) {
  res.json(await feedback.dismissPatientFeedback(req.auth.userId, req.body));
}
export async function getAdminFeedback(req, res) {
  const result = await feedback.listAdminFeedback(req.query);
  await auditSensitiveAccess(req, "PATIENT_FEEDBACK", result.feedback.map(row => row.id));
  res.json(result);
}
export async function moderatePatientFeedback(req, res) {
  res.json(await feedback.moderatePatientFeedback(requestAuditContext(req), req.params.id, req.body));
}
export async function getPublicFeedback(req, res) {
  res.json(await feedback.publicPatientFeedback(req.query));
}
