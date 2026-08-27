import { Router } from "express";
import {
  createWalkIn,
  findPatients,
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
  reviewPayment,
} from "../controllers/staffOperationsController.js";
import {
  authenticate,
  authorizePermission,
  authorizeRoles,
} from "../middleware/auth.js";

export const staffRouter = Router();

staffRouter.use(
  authenticate,
  authorizeRoles("OPD_STAFF"),
  authorizePermission("OPD_OPERATIONS_ACCESS"),
);
staffRouter.get("/profile", getProfile);
staffRouter.put("/profile", updateProfile);
staffRouter.get("/doctors", getDoctors);
staffRouter.get("/patients", findPatients);
staffRouter.post("/walk-ins", createWalkIn);
staffRouter.get("/appointments", getAppointments);
staffRouter.patch("/appointments/:id", processAppointment);
staffRouter.get("/payments", getPayments);
staffRouter.patch("/payments/:id/verify", reviewPayment);
staffRouter.get("/reports", getReports);
staffRouter.post("/reports", generateReport);
staffRouter.get("/reports/:id/download", downloadReport);
