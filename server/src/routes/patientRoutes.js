import { Router } from "express";
import {
  bookAppointment,
  cancelAppointment,
  cancelMedicalRequest,
  createPayMongoCheckout,
  createMedicalRequest,
  downloadMedicalRequestDocument,
  getAppointments,
  getMedicalRequestPriceRules,
  getMedicalRequests,
  getPayments,
  getProfile,
  getQueue,
  markMedicalRequestRead,
  payPayment,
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

export const patientRouter = Router();

patientRouter.use(
  authenticate,
  authorizeRoles("PATIENT"),
  authorizePermission("PATIENT_PORTAL_ACCESS"),
);
patientRouter.get("/profile", getProfile);
patientRouter.put("/profile", requireReverification, updateProfile);
patientRouter.use(requireCompletePatientProfile);
patientRouter.get("/appointments", getAppointments);
patientRouter.post("/appointments", bookAppointment);
patientRouter.patch("/appointments/:id/cancel", cancelAppointment);
patientRouter.get("/queue", getQueue);
patientRouter.get("/payments", getPayments);
patientRouter.post(
  "/payments/:id/paymongo-checkout",
  requireReverification,
  createPayMongoCheckout,
);
patientRouter.post(
  "/payments/:id/online-payment-sync",
  syncOnlinePayment,
);
patientRouter.patch(
  "/payments/:id/pay",
  requireReverification,
  payPayment,
);
patientRouter.get("/medical-request-price-rules", getMedicalRequestPriceRules);
patientRouter.get("/medical-requests", getMedicalRequests);
patientRouter.post("/medical-requests", createMedicalRequest);
patientRouter.get(
  "/medical-requests/:id/document",
  requireReverification,
  downloadMedicalRequestDocument,
);
patientRouter.patch("/medical-requests/:id/read", markMedicalRequestRead);
patientRouter.patch("/medical-requests/:id/cancel", cancelMedicalRequest);
