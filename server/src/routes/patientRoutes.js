import { Router } from "express";
import { getPatientFeedback, submitPatientFeedback, dismissPatientFeedback } from "../controllers/patientFeedbackController.js";
import { getPatientDoctorConcerns } from "../controllers/doctorConcernController.js";
import { activateInvitation } from "../controllers/patientInvitationController.js";
import { uploadPriorityId } from "../middleware/priorityUpload.js";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import {
  bookAppointment,
  cancelAppointment,
  cancelMedicalRequest,
  createPayMongoCheckout,
  createMedicalRequest,
  createRecordClaim,
  createRecordClaimFromProfile,
  downloadMedicalRequestDocument,
  deleteMailboxDocuments,
  getAppointments,
  getMedicalRequestPriceRules,
  getMedicalRequests,
  getMedicalRequestVisits,
  getPayments,
  getProfile,
  getQueue,
  getRecordClaimMatches,
  getRecordClaims,
  markMedicalRequestRead,
  payPayment,
  removeRecordClaim,
  syncOnlinePayment,
  updateProfile,
} from "../controllers/patientController.js";
import {
  authenticate,
  authorizePermission,
  authorizeRoles,
  requireCompletePatientProfile,
  requireReverification,
} from "../middleware/auth.js";
import {
  bindPatientPairing,
  cancelCurrentPatientPairing,
  getCurrentPatientPairing,
  pairingIpLimiter,
  patientPairingBindLimiter,
} from "../controllers/patientAccountPairingController.js";

/* Profile saves and explicit connection requests may surface masked matching
   hospital records. Somebody who already knows a name and date
   of birth could otherwise use it to find out whether that person is a patient
   here, so the attempts are bounded and every disclosure is audited. Keyed on
   the account rather than the address, because the account is what had to be
   created to reach this route at all. */
const recordMatchLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => req.auth?.userId ?? ipKeyGenerator(req.ip),
});
const feedbackWriteLimiter = rateLimit({
  windowMs: 60000, limit: 30, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => req.auth?.userId ?? ipKeyGenerator(req.ip),
});

export const patientRouter = Router();

patientRouter.use(
  authenticate,
  authorizeRoles("PATIENT"),
  authorizePermission("PATIENT_PORTAL_ACCESS"),
);
patientRouter.get("/profile", getProfile);
patientRouter.post("/invitation/activate", recordMatchLimiter, activateInvitation);
patientRouter.put(
  "/profile",
  recordMatchLimiter,
  requireReverification,
  updateProfile,
);
/* Mounted above the complete-profile gate on purpose: a patient waiting on a
   link has no patient record yet, and the gate would lock them out of the only
   screen that tells them what is happening. */
patientRouter.get("/record-claims", getRecordClaims);
patientRouter.post(
  "/record-claims/from-profile",
  recordMatchLimiter,
  createRecordClaimFromProfile,
);
patientRouter.post(
  "/record-claims/matches",
  recordMatchLimiter,
  getRecordClaimMatches,
);
patientRouter.post(
  "/record-claims",
  recordMatchLimiter,
  createRecordClaim,
);
patientRouter.delete("/record-claims/:targetPatientId", removeRecordClaim);
patientRouter.post(
  "/account-pairings/bind",
  patientPairingBindLimiter,
  pairingIpLimiter,
  bindPatientPairing,
);
patientRouter.get("/account-pairings/current", getCurrentPatientPairing);
patientRouter.delete(
  "/account-pairings/current",
  pairingIpLimiter,
  cancelCurrentPatientPairing,
);
patientRouter.use(requireCompletePatientProfile);
patientRouter.get("/feedback", getPatientFeedback);
patientRouter.post("/feedback", feedbackWriteLimiter, submitPatientFeedback);
patientRouter.post("/feedback/dismiss", feedbackWriteLimiter, dismissPatientFeedback);
patientRouter.get("/doctors/:id/concerns", getPatientDoctorConcerns);
patientRouter.get("/appointments", getAppointments);
patientRouter.post("/appointments", uploadPriorityId, bookAppointment);
patientRouter.patch("/appointments/:id/cancel", cancelAppointment);
patientRouter.get("/queue", getQueue);
patientRouter.get("/payments", getPayments);
patientRouter.post(
  "/payments/:id/paymongo-checkout",
  createPayMongoCheckout,
);
patientRouter.post(
  "/payments/:id/online-payment-sync",
  syncOnlinePayment,
);
patientRouter.patch(
  "/payments/:id/pay",
  payPayment,
);
patientRouter.get("/medical-request-price-rules", getMedicalRequestPriceRules);
patientRouter.get("/medical-request-visits", getMedicalRequestVisits);
patientRouter.get("/medical-requests", getMedicalRequests);
patientRouter.delete("/medical-requests/mailbox", deleteMailboxDocuments);
patientRouter.post("/medical-requests", createMedicalRequest);
patientRouter.get(
  "/medical-requests/:id/document",
  downloadMedicalRequestDocument,
);
patientRouter.patch("/medical-requests/:id/read", markMedicalRequestRead);
patientRouter.patch("/medical-requests/:id/cancel", cancelMedicalRequest);
