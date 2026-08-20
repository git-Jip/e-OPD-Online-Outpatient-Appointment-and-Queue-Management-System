import { Router } from "express";
import {
  addPriorityRequest,
  assignQueue,
  createWalkIn,
  findPatients,
  getAppointments,
  getDoctors,
  getProfile,
  getPriorityRequests,
  getQueues,
  processAppointment,
  updateProfile,
  updateQueue,
  updateQueueSession,
  verifyPriority,
} from "../controllers/staffController.js";
import {
  downloadReport,
  generateReport,
  getActivePriceRules,
  getPayments,
  getReports,
  reviewPayment,
  savePayment,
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
staffRouter.post("/appointments/:id/queue", assignQueue);
staffRouter.get("/queues", getQueues);
staffRouter.patch("/queues/:id/status", updateQueue);
staffRouter.patch("/queue-sessions/:id/status", updateQueueSession);
staffRouter.get("/priority-requests", getPriorityRequests);
staffRouter.post("/priority-requests", addPriorityRequest);
staffRouter.patch("/priority-requests/:id/verify", verifyPriority);
staffRouter.get("/price-rules", getActivePriceRules);
staffRouter.get("/payments", getPayments);
staffRouter.post("/appointments/:id/payment", savePayment);
staffRouter.patch("/payments/:id/verify", reviewPayment);
staffRouter.get("/reports", getReports);
staffRouter.post("/reports", generateReport);
staffRouter.get("/reports/:id/download", downloadReport);
