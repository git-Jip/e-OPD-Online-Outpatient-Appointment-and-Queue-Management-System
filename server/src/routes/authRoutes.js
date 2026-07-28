import { Router } from "express";
import { clerkMiddleware } from "@clerk/express";
import rateLimit from "express-rate-limit";
import {
  clerkSync,
  currentUser,
  forgotPassword,
  logIn,
  signUp,
  updatePassword,
} from "../controllers/authController.js";
import { clerkEnv } from "../config/env.js";
import { authenticate } from "../middleware/auth.js";

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 50,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});

export const authRouter = Router();
const optionalClerkMiddleware = clerkEnv.isConfigured
  ? clerkMiddleware()
  : (_req, _res, next) => next();

authRouter.use(authLimiter);
authRouter.post("/signup", signUp);
authRouter.post("/login", logIn);
authRouter.post("/clerk/sync", optionalClerkMiddleware, clerkSync);
authRouter.post("/forgot-password", forgotPassword);
authRouter.post("/reset-password", updatePassword);
authRouter.get("/me", authenticate, currentUser);
