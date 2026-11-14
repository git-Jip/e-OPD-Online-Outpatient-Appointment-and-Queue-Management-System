import { Router } from "express";
import { viewProfilePicture } from "../controllers/doctorPictureController.js";
import {
  getAvailability,
  getDoctors,
  getMonthlyAvailability,
} from "../controllers/doctorController.js";
import { authenticate, authorizeRoles } from "../middleware/auth.js";
import { getSpecializations } from "../controllers/doctorSpecializationController.js";

export const doctorRouter = Router();

doctorRouter.use(authenticate);

doctorRouter.get("/specializations", getSpecializations);
doctorRouter.get("/", authorizeRoles("PATIENT"), getDoctors);
doctorRouter.get("/:id/picture", authorizeRoles("PATIENT", "DOCTOR"), viewProfilePicture);
doctorRouter.get("/:id/monthly-availability", authorizeRoles("PATIENT", "DOCTOR_SECRETARY", "OPD_STAFF"), getMonthlyAvailability);
doctorRouter.get("/:id/availability", authorizeRoles("PATIENT", "DOCTOR_SECRETARY", "OPD_STAFF"), getAvailability);
