import { Router } from "express";
import {
  approveRecordClaimRequest,
  archivePatientRecord,
  createWalkIn,
  findPatients,
  getDuplicateFlags,
  getRecordClaims,
  rejectRecordClaimRequest,
  restorePatientRecord,
  getAppointments,
  getDoctors,
  getProfile,
  processAppointment,
  updateProfile,
} from "../controllers/staffController.js";
import {
  downloadReport,
  generateReport,
  getPayments,
  getReports,
} from "../controllers/staffOperationsController.js";
import {
  authenticate,
  authorizePermission,
  authorizeRoles,
  requireReverification,
} from "../middleware/auth.js";

export const staffRouter = Router();

staffRouter.use(
  authenticate,
  authorizeRoles("OPD_STAFF"),
  authorizePermission("OPD_OPERATIONS_ACCESS"),
);
staffRouter.get("/profile", getProfile);
staffRouter.put("/profile", requireReverification, updateProfile);
staffRouter.get("/doctors", getDoctors);
staffRouter.get("/patients", findPatients);
staffRouter.post(
  "/patients/:id/archive",
  authorizePermission("ARCHIVE_PATIENT_DIRECTORY"),
  requireReverification,
  archivePatientRecord,
);
staffRouter.post(
  "/patients/:id/restore",
  authorizePermission("ARCHIVE_PATIENT_DIRECTORY"),
  requireReverification,
  restorePatientRecord,
);
staffRouter.post("/walk-ins", createWalkIn);
staffRouter.get("/appointments", getAppointments);
staffRouter.patch("/appointments/:id", processAppointment);
staffRouter.get("/payments", getPayments);
staffRouter.get("/reports", getReports);
staffRouter.post("/reports", generateReport);
staffRouter.get("/reports/:id/download", downloadReport);

/* Record link review sits behind its own permission. Approving one hands a
   patient's entire visit history to a login, so an administrator can withdraw
   it without taking away the rest of OPD operations. Approve and reject carry
   reverification, which for OPD staff means a fresh second factor. */
staffRouter.get(
  "/record-claims",
  authorizePermission("PATIENT_RECORD_CLAIM_REVIEW"),
  getRecordClaims,
);
staffRouter.post(
  "/record-claims/:id/approve",
  authorizePermission("PATIENT_RECORD_CLAIM_REVIEW"),
  requireReverification,
  approveRecordClaimRequest,
);
staffRouter.post(
  "/record-claims/:id/reject",
  authorizePermission("PATIENT_RECORD_CLAIM_REVIEW"),
  requireReverification,
  rejectRecordClaimRequest,
);
staffRouter.get(
  "/duplicate-flags",
  authorizePermission("PATIENT_RECORD_CLAIM_REVIEW"),
  getDuplicateFlags,
);
