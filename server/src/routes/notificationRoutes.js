import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import {
  deleteReadNotifications,
  getNotifications,
  readAllNotifications,
  readNotification,
} from "../controllers/notificationController.js";
import { authenticate, authorizePermission, authorizeRoles } from "../middleware/auth.js";
import { requestAuditContext, writeAuditTrail } from "../services/auditService.js";

export const notificationRouter = Router();

notificationRouter.use(authenticate);
notificationRouter.get("/", getNotifications);
notificationRouter.patch("/read-all", readAllNotifications);
notificationRouter.delete("/read", deleteReadNotifications);
notificationRouter.post(
  "/admin-events/bulk-archive-failure",
  authorizeRoles("OPD_STAFF", "DOCTOR_SECRETARY"),
  authorizePermission("ARCHIVE_PATIENT_DIRECTORY"),
  rateLimit({
    windowMs: 60 * 60 * 1000, limit: 20,
    keyGenerator: (req) => req.auth.userId,
    standardHeaders: "draft-8", legacyHeaders: false,
  }),
  async (req, res) => {
    const { selectedCount, failureCount } = z.object({
      selectedCount: z.number().int().min(2).max(Number.MAX_SAFE_INTEGER),
      failureCount: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
    }).refine((input) => input.failureCount <= input.selectedCount).parse(req.body);
    await writeAuditTrail({
      ...requestAuditContext(req), action: "BULK_PATIENT_ARCHIVE_FAILED",
      outcome: "FAILED",
      entityType: "PATIENT_DIRECTORY", newValues: { selectedCount, failureCount },
    });
    res.status(202).json({ message: "Bulk archive failure reported to administrators." });
  },
);
notificationRouter.patch("/:id/read", readNotification);
