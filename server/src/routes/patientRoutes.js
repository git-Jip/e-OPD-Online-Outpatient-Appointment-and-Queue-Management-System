import { Router } from "express";
import {
  bookAppointment,
  cancelAppointment,
  cancelMedicalRequest,
  createMedicalRequest,
  downloadMedicalRequestDocument,
  getAppointments,
  getMedicalRequestPriceRules,
  getMedicalRequests,
  getPayments,
  getProfile,
  getQueue,
  payPayment,
  updateProfile,
} from "../controllers/patientController.js";
import {
  authenticate,
  authorizePermission,
  authorizeRoles,
  requireCompletePatientProfile,
} from "../middleware/auth.js";

export const patientRouter = Router();

patientRouter.use(
  authenticate,
  authorizeRoles("PATIENT"),
  authorizePermission("PATIENT_PORTAL_ACCESS"),
);
patientRouter.get("/profile", getProfile);
patientRouter.put("/profile", updateProfile);
patientRouter.use(requireCompletePatientProfile);
patientRouter.get("/appointments", getAppointments);
patientRouter.post("/appointments", bookAppointment);
patientRouter.patch("/appointments/:id/cancel", cancelAppointment);
patientRouter.get("/queue", getQueue);
patientRouter.get("/payments", getPayments);
patientRouter.patch("/payments/:id/pay", payPayment);
patientRouter.get("/medical-request-price-rules", getMedicalRequestPriceRules);
patientRouter.get("/medical-requests", getMedicalRequests);
patientRouter.post("/medical-requests", createMedicalRequest);
patientRouter.get("/medical-requests/:id/document", downloadMedicalRequestDocument);
patientRouter.patch("/medical-requests/:id/cancel", cancelMedicalRequest);
