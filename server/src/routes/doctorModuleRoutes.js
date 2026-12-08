import { Router } from "express";
import { saveQueuePrioritySettings } from "../controllers/queuePrioritySettingsController.js";
import { getProfilePicture, saveProfilePicture, removeProfilePicture } from "../controllers/doctorPictureController.js";
import { uploadDoctorPicture } from "../middleware/doctorPictureUpload.js";
import {
  getManagedConcerns, createManagedConcern, updateManagedConcern, removeManagedConcern,
} from "../controllers/doctorConcernController.js";
import rateLimit from "express-rate-limit";
import { archiveCertificate, certificateDocument, changeCertificateLayout, createCertificate, deleteCertificateDraft, finishCertificate, fromRequest, getCertificateEditor, getCertificateVisits, getCertificates, legacyCertificateEditor, legacyFinishCertificate, legacyPreviewCertificate, legacySaveCertificate, previewCertificate, previewUnsavedCertificate, releaseCertificate, restoreCertificate, saveCertificateDraft } from "../controllers/medicalCertificateController.js";
import { getSignature, removeSignature, saveSignature } from "../controllers/doctorSignatureController.js";
import { uploadDoctorSignature } from "../middleware/doctorSignatureUpload.js";
import {
  addUnavailability,
  addPriorityRequest,
  archivePatientRecord,
  autoAssignQueues,
  assignAppointmentQueue,
  callAppointmentPatient,
  createSecretaryWalkIn,
  findWalkInPatients,
  callQueue,
  cancelAppointment,
  cancelAppointmentsByDate,
  createSchedule,
  createScheduleBatch,
  deleteMedicalRequestDocument,
  deleteSchedule,
  generatePaymentQr,
  getAppointmentPatient,
  getAppointments,
  markAppointmentNoShow,
  getQueueDisplay,
  getMedicalRequests,
  fulfillMedicalRequest,
  downloadMedicalRequestDocument,
  getPayments,
  getPaymentHistory,
  getCheckoutExceptions,
  getPaymentQrStatus,
  getPriorityRequests,
  downloadPriorityDocument,
  getActivePriceRules,
  getDiscountRules,
  createManagedDiscountRule,
  updateManagedDiscountRule,
  removeManagedDiscountRule,
  getManagedPriceRules,
  createManagedPriceRule,
  updateManagedPriceRule,
  removeManagedPriceRule,
  removeManagedPriceTemplate,
  getPatients,
  getProfile,
  getSchedules,
  getUnavailability,
  notifyQueue,
  releaseMedicalRequest,
  removeUnavailability,
  restorePatientRecord,
  reviewAppointment,
  reviewMedicalRequest,
  reviewPayment,
  reviewCheckoutException,
  saveAppointmentDiagnosis,
  saveMedicalRequestPayment,
  savePayment,
  uploadMedicalRequestDocument,
  updateProfile,
  updateQueueSession,
  updateSchedule,
  verifyPriority,
} from "../controllers/doctorModuleController.js";
import { uploadMedicalRequestDocument as uploadDocument } from "../middleware/upload.js";
import {
  authenticate,
  authorizePermission,
  authorizeRoles,
  requireProfileReverification,
  requireReverification,
} from "../middleware/auth.js";

export const doctorModuleRouter = Router();

doctorModuleRouter.use(
  authenticate,
  authorizeRoles("DOCTOR", "DOCTOR_SECRETARY"),
  authorizePermission("DOCTOR_MODULE_ACCESS"),
);
doctorModuleRouter.get("/profile", getProfile);
doctorModuleRouter.put("/profile", requireProfileReverification, updateProfile);
doctorModuleRouter.get("/profile/picture", authorizeRoles("DOCTOR"), getProfilePicture);
doctorModuleRouter.put("/profile/picture", authorizeRoles("DOCTOR"), requireProfileReverification, uploadDoctorPicture, saveProfilePicture);
doctorModuleRouter.delete("/profile/picture", authorizeRoles("DOCTOR"), requireProfileReverification, removeProfilePicture);

doctorModuleRouter.get("/profile/signature", authorizeRoles("DOCTOR"), getSignature);
doctorModuleRouter.put("/profile/signature", authorizeRoles("DOCTOR"), uploadDoctorSignature, saveSignature);
doctorModuleRouter.delete("/profile/signature", authorizeRoles("DOCTOR"), removeSignature);
doctorModuleRouter.get("/schedules", getSchedules);
doctorModuleRouter.post("/schedules", createSchedule);
doctorModuleRouter.post("/schedules/batch", createScheduleBatch);
doctorModuleRouter.put("/schedules/:id", updateSchedule);
doctorModuleRouter.delete("/schedules/:id", deleteSchedule);
doctorModuleRouter.get("/unavailability", getUnavailability);
doctorModuleRouter.post("/unavailability", addUnavailability);
doctorModuleRouter.delete("/unavailability/:id", removeUnavailability);
doctorModuleRouter.get("/appointments", getAppointments);
doctorModuleRouter.get("/appointments/:id/patient", getAppointmentPatient);
doctorModuleRouter.get("/managed-concerns", authorizeRoles("DOCTOR_SECRETARY"), getManagedConcerns);
doctorModuleRouter.post("/managed-concerns", authorizeRoles("DOCTOR_SECRETARY"), createManagedConcern);
doctorModuleRouter.put("/managed-concerns/:id", authorizeRoles("DOCTOR_SECRETARY"), updateManagedConcern);
doctorModuleRouter.delete("/managed-concerns/:id", authorizeRoles("DOCTOR_SECRETARY"), removeManagedConcern);
doctorModuleRouter.get("/queue-display", authorizeRoles("DOCTOR_SECRETARY"), getQueueDisplay);
doctorModuleRouter.patch(
  "/appointments/:id/diagnosis",
  authorizeRoles("DOCTOR"),
  saveAppointmentDiagnosis,
);
doctorModuleRouter.patch(
  "/appointments/:id/no-show",
  authorizeRoles("DOCTOR"),
  markAppointmentNoShow,
);
doctorModuleRouter.get("/patients", getPatients);
/* Narrowed to the secretary inside a router both roles share, the same way
   the diagnosis route above is narrowed to the doctor. The permission is the
   control; the role check is a second one, so granting a doctor the
   permission by mistake still does not hand them the action. */
doctorModuleRouter.post(
  "/patients/:id/archive",
  authorizeRoles("DOCTOR_SECRETARY"),
  authorizePermission("ARCHIVE_PATIENT_DIRECTORY"),
  archivePatientRecord,
);
doctorModuleRouter.post(
  "/patients/:id/restore",
  authorizeRoles("DOCTOR_SECRETARY"),
  authorizePermission("ARCHIVE_PATIENT_DIRECTORY"),
  restorePatientRecord,
);
doctorModuleRouter.get(
  "/medical-requests",
  getMedicalRequests,
);

const certificateLimit = rateLimit({ windowMs: 60000, limit: 30, standardHeaders: true, legacyHeaders: false });
doctorModuleRouter.get("/certificates/visits", authorizeRoles("DOCTOR"), getCertificateVisits);
doctorModuleRouter.get("/certificates/patients", authorizeRoles("DOCTOR"), getCertificateVisits);
doctorModuleRouter.get("/certificates", authorizeRoles("DOCTOR"), getCertificates);
doctorModuleRouter.post("/certificates", authorizeRoles("DOCTOR"), certificateLimit, createCertificate);
doctorModuleRouter.post("/certificates/preview", authorizeRoles("DOCTOR"), certificateLimit, previewUnsavedCertificate);
doctorModuleRouter.post("/certificates/from-request/:id", authorizeRoles("DOCTOR"), certificateLimit, fromRequest);
doctorModuleRouter.get("/certificates/:id", authorizeRoles("DOCTOR"), getCertificateEditor);
doctorModuleRouter.put("/certificates/:id", authorizeRoles("DOCTOR"), certificateLimit, saveCertificateDraft);
doctorModuleRouter.patch("/certificates/:id/layout", authorizeRoles("DOCTOR"), certificateLimit, changeCertificateLayout);
doctorModuleRouter.delete("/certificates/:id", authorizeRoles("DOCTOR"), certificateLimit, deleteCertificateDraft);
doctorModuleRouter.post("/certificates/:id/archive", authorizeRoles("DOCTOR"), certificateLimit, archiveCertificate);
doctorModuleRouter.post("/certificates/:id/restore", authorizeRoles("DOCTOR"), certificateLimit, restoreCertificate);
doctorModuleRouter.post("/certificates/:id/preview", authorizeRoles("DOCTOR"), certificateLimit, previewCertificate);
doctorModuleRouter.post("/certificates/:id/finalize", authorizeRoles("DOCTOR"), certificateLimit, finishCertificate);
doctorModuleRouter.patch("/certificates/:id/release", authorizeRoles("DOCTOR"), certificateLimit, releaseCertificate);
doctorModuleRouter.get("/certificates/:id/document", authorizeRoles("DOCTOR"), certificateDocument);
doctorModuleRouter.get("/medical-requests/:id/certificate", authorizeRoles("DOCTOR"), legacyCertificateEditor);
doctorModuleRouter.put("/medical-requests/:id/certificate", authorizeRoles("DOCTOR"), certificateLimit, legacySaveCertificate);
doctorModuleRouter.post("/medical-requests/:id/certificate/preview", authorizeRoles("DOCTOR"), certificateLimit, legacyPreviewCertificate);
doctorModuleRouter.post("/medical-requests/:id/certificate/finalize", authorizeRoles("DOCTOR"), certificateLimit, legacyFinishCertificate);
doctorModuleRouter.patch(
  "/medical-requests/:id",
  authorizeRoles("DOCTOR_SECRETARY", "DOCTOR"),
  reviewMedicalRequest,
);
doctorModuleRouter.post(
  "/medical-requests/:id/document",
  authorizeRoles("DOCTOR"),
  uploadDocument.single("document"),
  uploadMedicalRequestDocument,
);
doctorModuleRouter.delete(
  "/medical-requests/:id/document",
  authorizeRoles("DOCTOR"),
  requireReverification,
  deleteMedicalRequestDocument,
);
doctorModuleRouter.patch(
  "/medical-requests/:id/release",
  authorizeRoles("DOCTOR"),
  releaseMedicalRequest,
);
doctorModuleRouter.patch(
  "/medical-requests/:id/fulfill",
  authorizeRoles("DOCTOR_SECRETARY"),
  certificateLimit,
  fulfillMedicalRequest,
);
doctorModuleRouter.get(
  "/medical-requests/:id/document",
  authorizeRoles("DOCTOR_SECRETARY"),
  downloadMedicalRequestDocument,
);
doctorModuleRouter.get(
  "/payments",
  authorizeRoles("DOCTOR_SECRETARY"),
  getPayments,
);
doctorModuleRouter.get(
  "/payments/history",
  authorizeRoles("DOCTOR_SECRETARY"),
  getPaymentHistory,
);
doctorModuleRouter.get(
  "/payments/reconciliation",
  authorizeRoles("DOCTOR_SECRETARY"),
  getCheckoutExceptions,
);
doctorModuleRouter.patch(
  "/payments/reconciliation/:id/review",
  authorizeRoles("DOCTOR_SECRETARY"),
  reviewCheckoutException,
);
doctorModuleRouter.get(
  "/price-rules",
  authorizeRoles("DOCTOR_SECRETARY"),
  getActivePriceRules,
);
doctorModuleRouter.get("/managed-price-rules", authorizeRoles("DOCTOR_SECRETARY"), authorizePermission("MANAGE_PRICE_RULES"), getManagedPriceRules);
doctorModuleRouter.post("/managed-price-rules", authorizeRoles("DOCTOR_SECRETARY"), authorizePermission("MANAGE_PRICE_RULES"), createManagedPriceRule);
doctorModuleRouter.put("/managed-price-rules/:id", authorizeRoles("DOCTOR_SECRETARY"), authorizePermission("MANAGE_PRICE_RULES"), updateManagedPriceRule);
doctorModuleRouter.delete("/managed-price-rules/templates/:code", authorizeRoles("DOCTOR_SECRETARY"), authorizePermission("MANAGE_PRICE_RULES"), removeManagedPriceTemplate);
doctorModuleRouter.delete("/managed-price-rules/:id", authorizeRoles("DOCTOR_SECRETARY"), authorizePermission("MANAGE_PRICE_RULES"), removeManagedPriceRule);
doctorModuleRouter.get("/discount-rules", authorizeRoles("DOCTOR_SECRETARY"), getDiscountRules);
doctorModuleRouter.get("/managed-discount-rules", authorizeRoles("DOCTOR_SECRETARY"), authorizePermission("MANAGE_PRICE_RULES"), getDiscountRules);
doctorModuleRouter.post("/managed-discount-rules", authorizeRoles("DOCTOR_SECRETARY"), authorizePermission("MANAGE_PRICE_RULES"), createManagedDiscountRule);
doctorModuleRouter.put("/managed-discount-rules/:id", authorizeRoles("DOCTOR_SECRETARY"), authorizePermission("MANAGE_PRICE_RULES"), updateManagedDiscountRule);
doctorModuleRouter.delete("/managed-discount-rules/:id", authorizeRoles("DOCTOR_SECRETARY"), authorizePermission("MANAGE_PRICE_RULES"), removeManagedDiscountRule);
doctorModuleRouter.post(
  "/appointments/:id/payment",
  authorizeRoles("DOCTOR_SECRETARY"),
  savePayment,
);
doctorModuleRouter.post(
  "/medical-requests/:id/payment",
  authorizeRoles("DOCTOR_SECRETARY"),
  saveMedicalRequestPayment,
);
doctorModuleRouter.patch(
  "/payments/:id/verify",
  authorizeRoles("DOCTOR_SECRETARY"),
  reviewPayment,
);
doctorModuleRouter.post(
  "/payments/:id/qr",
  authorizeRoles("DOCTOR_SECRETARY"),
  generatePaymentQr,
);
doctorModuleRouter.get(
  "/payments/:id/qr",
  authorizeRoles("DOCTOR_SECRETARY"),
  getPaymentQrStatus,
);
doctorModuleRouter.patch(
  "/queues/:id/status",
  authorizeRoles("DOCTOR_SECRETARY"),
  callQueue,
);
doctorModuleRouter.patch(
  "/queue-sessions/:id/status",
  authorizeRoles("DOCTOR_SECRETARY"),
  updateQueueSession,
);
doctorModuleRouter.patch("/queue-priority-settings", authorizeRoles("DOCTOR_SECRETARY"), saveQueuePrioritySettings);
doctorModuleRouter.post(
  "/queues/auto-assign",
  authorizeRoles("DOCTOR_SECRETARY"),
  autoAssignQueues,
);
doctorModuleRouter.post(
  "/queues/:id/notify",
  authorizeRoles("DOCTOR_SECRETARY"),
  notifyQueue,
);
doctorModuleRouter.get(
  "/priority-requests",
  authorizeRoles("DOCTOR_SECRETARY"),
  getPriorityRequests,
);
doctorModuleRouter.get(
  "/priority-requests/:id/document",
  authorizeRoles("DOCTOR_SECRETARY"),
  downloadPriorityDocument,
);
doctorModuleRouter.post(
  "/priority-requests",
  authorizeRoles("DOCTOR_SECRETARY"),
  addPriorityRequest,
);
doctorModuleRouter.patch(
  "/priority-requests/:id/verify",
  authorizeRoles("DOCTOR_SECRETARY"),
  verifyPriority,
);
doctorModuleRouter.post(
  "/appointments/:id/queue",
  authorizeRoles("DOCTOR_SECRETARY"),
  assignAppointmentQueue,
);
doctorModuleRouter.post(
  "/appointments/:id/call",
  authorizeRoles("DOCTOR_SECRETARY"),
  callAppointmentPatient,
);
doctorModuleRouter.post(
  "/walk-ins",
  authorizeRoles("DOCTOR_SECRETARY"),
  createSecretaryWalkIn,
);
doctorModuleRouter.get(
  "/walk-in-patients",
  authorizeRoles("DOCTOR_SECRETARY"),
  findWalkInPatients,
);
doctorModuleRouter.post("/appointment-cancellations", cancelAppointmentsByDate);
doctorModuleRouter.patch(
  "/appointments/:id/review",
  authorizeRoles("DOCTOR_SECRETARY"),
  reviewAppointment,
);
doctorModuleRouter.patch("/appointments/:id/cancel", cancelAppointment);
