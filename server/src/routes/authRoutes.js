import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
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
import { authenticate, authenticateMfaIdentity } from "../middleware/auth.js";
import {
  mfaConfirm,
  mfaEnroll,
  mfaRecover,
  mfaRevoke,
  mfaStatus,
  mfaStepUp,
  mfaVerify,
} from "../controllers/applicationMfaController.js";
import { AppError } from "../common/utils/AppError.js";
import { limitApplicationMfaAttempts } from "../security/applicationMfaAttemptBudget.js";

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
// Keep the local proof isolated from the production release switch.
function isLoopback(address) {
  return address === "127.0.0.1" || address === "::1" ||
    address === "::ffff:127.0.0.1";
}

export function isLocalApplicationMfaProbeEnabled(req, config = process.env) {
  if (config.NODE_ENV === "production" ||
      config.EOPD_APPLICATION_MFA_RELEASE !== "enabled" ||
      config.EOPD_APPLICATION_MFA_LOCAL_PROBE !== "enabled" ||
      !isLoopback(req.socket?.localAddress) ||
      !isLoopback(req.socket?.remoteAddress)) return false;

  const expected = config.EOPD_APPLICATION_MFA_PROBE_TOKEN;
  const supplied = req.get("x-eopd-mfa-probe-token");
  if (typeof expected !== "string" || !/^[A-Za-z0-9_-]{32,}$/.test(expected) ||
      typeof supplied !== "string" || !/^[A-Za-z0-9_-]+$/.test(supplied) ||
      supplied.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}

export function isApplicationMfaRouteAvailable(req, config = process.env) {
  if (config.NODE_ENV === "production") {
    return config.EOPD_APPLICATION_MFA_RELEASE === "enabled" &&
      config.EOPD_APPLICATION_MFA_LOCAL_PROBE !== "enabled" &&
      !config.EOPD_APPLICATION_MFA_PROBE_TOKEN;
  }
  return isLocalApplicationMfaProbeEnabled(req, config);
}

authRouter.use("/mfa", (req, _res, next) => {
  if (isApplicationMfaRouteAvailable(req)) return next();
  next(new AppError("Authenticator setup is not available yet.", 503));
});
authRouter.get("/mfa/status", authenticateMfaIdentity, mfaStatus);
authRouter.post("/mfa/revoke", authenticateMfaIdentity, mfaRevoke);
authRouter.post("/mfa/enroll", authenticateMfaIdentity, limitApplicationMfaAttempts, mfaEnroll);
authRouter.post("/mfa/confirm", authenticateMfaIdentity, limitApplicationMfaAttempts, mfaConfirm);
authRouter.post("/mfa/verify", authenticateMfaIdentity, limitApplicationMfaAttempts, mfaVerify);
authRouter.post("/mfa/recover", authenticateMfaIdentity, limitApplicationMfaAttempts, mfaRecover);
authRouter.post("/mfa/step-up", authenticateMfaIdentity, limitApplicationMfaAttempts, mfaStepUp);
