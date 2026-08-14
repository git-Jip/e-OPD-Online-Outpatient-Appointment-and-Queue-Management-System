import { Router } from "express";
import {
  authenticate,
  authorizeRoles,
  requireCompletePatientProfile,
} from "../middleware/auth.js";

export const dashboardRouter = Router();

dashboardRouter.get(
  "/patient",
  authenticate,
  authorizeRoles("PATIENT"),
  requireCompletePatientProfile,
  (_req, res) => res.json({ message: "Patient dashboard access granted." }),
);

dashboardRouter.get(
  "/doctor",
  authenticate,
  authorizeRoles("DOCTOR"),
  (_req, res) => res.json({ message: "Doctor dashboard access granted." }),
);

dashboardRouter.get(
  "/secretary",
  authenticate,
  authorizeRoles("DOCTOR_SECRETARY"),
  (_req, res) => res.json({ message: "Doctor secretary dashboard access granted." }),
);

dashboardRouter.get(
  "/staff",
  authenticate,
  authorizeRoles("OPD_STAFF"),
  (_req, res) => res.json({ message: "OPD staff dashboard access granted." }),
);

dashboardRouter.get(
  "/admin",
  authenticate,
  authorizeRoles("ADMIN"),
  (_req, res) => res.json({ message: "Administrator dashboard access granted." }),
);
