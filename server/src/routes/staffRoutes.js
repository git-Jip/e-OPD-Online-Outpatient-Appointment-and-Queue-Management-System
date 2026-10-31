import { Router } from "express";
import {
  approveRecordClaimRequest,
  archivePatientRecord,
  createWalkIn,
  escalateRecordClaimRequest,
  findPatients,
  getDuplicateFlags,
  getRecordClaims,
  getPendingRecordClaimsForPatient,
  rejectRecordClaimRequest,
  refusePendingRecordClaimRequest,
  restorePatientRecord,
  getAppointments,
  getDoctors,
  getProfile,
  processAppointment,
  updateProfile,
} from "../controllers/staffController.js";
import {
  archiveGeneratedReport,
  deleteGeneratedReport,
  downloadReport,
  generateReport,
  getPayments,
  getReports,
  restoreGeneratedReport,
} from "../controllers/staffOperationsController.js";
import {
  authenticate,
  authorizePermission,
  authorizeRoles,
  requireProfileReverification,
} from "../middleware/auth.js";
import {
  cancelStaffPairing,
  completeStaffPairing,
  issueStaffPairing,
  pairingIpLimiter,
  previewStaffPairing,
  staffPairingIssueLimiter,
} from "../controllers/patientAccountPairingController.js";

export const staffRouter = Router();

staffRouter.use(
  authenticate,
  authorizeRoles("OPD_STAFF"),
  authorizePermission("OPD_OPERATIONS_ACCESS"),
);
staffRouter.get("/profile", getProfile);
staffRouter.put("/profile", requireProfileReverification, updateProfile);
staffRouter.get("/doctors", getDoctors);
staffRouter.get("/patients", findPatients);
staffRouter.post(
  "/patients/:id/archive",
  authorizePermission("ARCHIVE_PATIENT_DIRECTORY"),
  archivePatientRecord,
);
staffRouter.post(
  "/patients/:id/restore",
  authorizePermission("ARCHIVE_PATIENT_DIRECTORY"),
  restorePatientRecord,
);
staffRouter.post("/walk-ins", createWalkIn);
staffRouter.post(
  "/patients/:id/account-pairings",
  authorizePermission("PATIENT_RECORD_CLAIM_REVIEW"),
  staffPairingIssueLimiter,
  pairingIpLimiter,
  issueStaffPairing,
);
staffRouter.get(
  "/account-pairings/:id",
  authorizePermission("PATIENT_RECORD_CLAIM_REVIEW"),
  previewStaffPairing,
);
staffRouter.delete(
  "/account-pairings/:id",
  authorizePermission("PATIENT_RECORD_CLAIM_REVIEW"),
  pairingIpLimiter,
  cancelStaffPairing,
);
staffRouter.post(
  "/account-pairings/:id/complete",
  authorizePermission("PATIENT_RECORD_CLAIM_REVIEW"),
  completeStaffPairing,
);
staffRouter.get(
  "/patients/:id/pending-record-claims",
  authorizePermission("PATIENT_RECORD_CLAIM_REVIEW"),
  getPendingRecordClaimsForPatient,
);
staffRouter.post(
  "/patients/:id/pending-record-claims/:claimId/refuse",
  authorizePermission("PATIENT_RECORD_CLAIM_REVIEW"),
  refusePendingRecordClaimRequest,
);
staffRouter.post(
  "/patients/:id/pending-record-claims/:claimId/escalate",
  authorizePermission("PATIENT_RECORD_CLAIM_REVIEW"),
  escalateRecordClaimRequest,
);
staffRouter.get("/appointments", getAppointments);
staffRouter.patch("/appointments/:id", processAppointment);
staffRouter.get("/payments", getPayments);
staffRouter.get("/reports", getReports);
staffRouter.post("/reports", generateReport);
staffRouter.post("/reports/:id/archive", archiveGeneratedReport);
staffRouter.post("/reports/:id/restore", restoreGeneratedReport);
staffRouter.delete("/reports/:id", deleteGeneratedReport);
staffRouter.get("/reports/:id/download", downloadReport);

/* Record link review sits behind its own permission. Approving one hands a
   patient's entire visit history to a login, so an administrator can withdraw
   it without taking away the rest of OPD operations. Personnel sign-in MFA and
   record ownership proof still apply without an additional action prompt. */
staffRouter.get(
  "/record-claims",
  authorizePermission("PATIENT_RECORD_CLAIM_REVIEW"),
  getRecordClaims,
);
staffRouter.post(
  "/record-claims/:id/approve",
  authorizePermission("PATIENT_RECORD_CLAIM_REVIEW"),
  approveRecordClaimRequest,
);
staffRouter.post(
  "/record-claims/:id/reject",
  authorizePermission("PATIENT_RECORD_CLAIM_REVIEW"),
  rejectRecordClaimRequest,
);
staffRouter.get(
  "/duplicate-flags",
  authorizePermission("PATIENT_RECORD_CLAIM_REVIEW"),
  getDuplicateFlags,
);
