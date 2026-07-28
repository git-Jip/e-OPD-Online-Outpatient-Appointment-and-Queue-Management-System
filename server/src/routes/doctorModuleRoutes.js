import { Router } from "express";
import {
  addUnavailability,
  cancelAppointment,
  createSchedule,
  deactivateSchedule,
  getAppointments,
  getPatients,
  getProfile,
  getSchedules,
  getUnavailability,
  removeUnavailability,
  updateProfile,
  updateSchedule,
} from "../controllers/doctorModuleController.js";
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
doctorModuleRouter.patch("/appointments/:id/cancel", cancelAppointment);
