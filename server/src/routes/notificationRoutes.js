import { Router } from "express";
import {
  getNotifications,
  readAllNotifications,
  readNotification,
} from "../controllers/notificationController.js";
import { authenticate } from "../middleware/auth.js";

export const notificationRouter = Router();

notificationRouter.use(authenticate);
notificationRouter.get("/", getNotifications);
notificationRouter.patch("/read-all", readAllNotifications);
notificationRouter.patch("/:id/read", readNotification);
