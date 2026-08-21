import { Router } from "express";
import {
  addUnavailability,
  cancelAppointment,
  cancelAppointmentsByDate,
  createSchedule,
  deleteMedicalRequestDocument,
  deactivateSchedule,
  getAppointments,
  getMedicalRequests,
  getPayments,
  getActivePriceRules,
  getPatients,
  getProfile,
  getSchedules,
  getUnavailability,
  removeUnavailability,
  reviewMedicalRequest,
  reviewPayment,
  savePayment,
  uploadMedicalRequestDocument,
  updateProfile,
  updateSchedule,
} from "../controllers/doctorModuleController.js";
import { uploadMedicalRequestDocument as uploadDocument } from "../middleware/upload.js";
import {
  authenticate,
  authorizePermission,
  authorizeRoles,
} from "../middleware/auth.js";

export const doctorModuleRouter = Router();

doctorModuleRouter.use(
  authenticate,
  authorizeRoles("DOCTOR", "DOCTOR_SECRETARY"),
  authorizePermission("DOCTOR_MODULE_ACCESS"),
);
doctorModuleRouter.get("/profile", getProfile);
doctorModuleRouter.put("/profile", updateProfile);
doctorModuleRouter.get("/schedules", getSchedules);
doctorModuleRouter.post("/schedules", createSchedule);
doctorModuleRouter.put("/schedules/:id", updateSchedule);
doctorModuleRouter.delete("/schedules/:id", deactivateSchedule);
doctorModuleRouter.get("/unavailability", getUnavailability);
doctorModuleRouter.post("/unavailability", addUnavailability);
doctorModuleRouter.delete("/unavailability/:id", removeUnavailability);
doctorModuleRouter.get("/appointments", getAppointments);
doctorModuleRouter.get("/patients", getPatients);
doctorModuleRouter.get(
  "/medical-requests",
  authorizeRoles("DOCTOR_SECRETARY"),
  getMedicalRequests,
);
doctorModuleRouter.patch(
  "/medical-requests/:id",
  authorizeRoles("DOCTOR_SECRETARY"),
  reviewMedicalRequest,
);
doctorModuleRouter.post(
  "/medical-requests/:id/document",
  authorizeRoles("DOCTOR_SECRETARY"),
  uploadDocument.single("document"),
  uploadMedicalRequestDocument,
);
doctorModuleRouter.delete(
  "/medical-requests/:id/document",
  authorizeRoles("DOCTOR_SECRETARY"),
  deleteMedicalRequestDocument,
);
doctorModuleRouter.get(
  "/payments",
  authorizeRoles("DOCTOR_SECRETARY"),
  getPayments,
);
doctorModuleRouter.get(
  "/price-rules",
  authorizeRoles("DOCTOR_SECRETARY"),
  getActivePriceRules,
);
doctorModuleRouter.post(
  "/appointments/:id/payment",
  authorizeRoles("DOCTOR_SECRETARY"),
  savePayment,
);
doctorModuleRouter.patch(
  "/payments/:id/verify",
  authorizeRoles("DOCTOR_SECRETARY"),
  reviewPayment,
);
doctorModuleRouter.post("/appointment-cancellations", cancelAppointmentsByDate);
doctorModuleRouter.patch("/appointments/:id/cancel", cancelAppointment);
