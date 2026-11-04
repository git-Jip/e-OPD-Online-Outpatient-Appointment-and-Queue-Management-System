import express, { Router } from "express";
import rateLimit from "express-rate-limit";
import { authenticate, authorizeRoles } from "../middleware/auth.js";
import { preparePwaOffline, synchronizePwaAction } from "../services/pwaOfflineService.js";

export const pwaOfflineRouter = Router();
pwaOfflineRouter.use(authenticate, authorizeRoles("DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF"));
pwaOfflineRouter.use(express.json({ limit: "3mb" }));
pwaOfflineRouter.post("/bootstrap", rateLimit({ windowMs: 60000, limit: 6, standardHeaders: true, legacyHeaders: false }), async (req, res) => {
  res.json(await preparePwaOffline(req, req.body));
});
pwaOfflineRouter.post("/actions", rateLimit({ windowMs: 60000, limit: 120, standardHeaders: true, legacyHeaders: false }), async (req, res) => {
  res.json(await synchronizePwaAction(req, req.body));
});
