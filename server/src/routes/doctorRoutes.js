import { Router } from "express";
import {
  getAvailability,
  getDoctors,
  getMonthlyAvailability,
} from "../controllers/doctorController.js";
import { authenticate, authorizeRoles } from "../middleware/auth.js";

export const doctorRouter = Router();

doctorRouter.use(authenticate, authorizeRoles("PATIENT"));
doctorRouter.get("/", getDoctors);
doctorRouter.get("/:id/monthly-availability", getMonthlyAvailability);
doctorRouter.get("/:id/availability", getAvailability);
