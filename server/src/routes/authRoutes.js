import { Router } from "express";
import rateLimit from "express-rate-limit";
import {
  clerkSync,
  currentUser,
  forgotPassword,
  logIn,
  signUp,
  updatePassword,
} from "../controllers/authController.js";
import { isLegacyPasswordAuthEnabled } from "../config/env.js";
import { authenticate } from "../middleware/auth.js";

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 50,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});

export const authRouter = Router();

authRouter.use(authLimiter);
if (isLegacyPasswordAuthEnabled()) {
  authRouter.post("/signup", signUp);
  authRouter.post("/login", logIn);
  authRouter.post("/forgot-password", forgotPassword);
  authRouter.post("/reset-password", updatePassword);
}
authRouter.post("/clerk/sync", clerkSync);
authRouter.get("/me", authenticate, currentUser);
