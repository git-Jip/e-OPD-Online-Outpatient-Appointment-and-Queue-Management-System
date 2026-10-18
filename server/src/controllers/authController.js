import {
  clerkClient,
  getAuth,
} from "@clerk/express";
import { randomUUID } from "node:crypto";
import { clerkEnv } from "../config/env.js";
import { AppError } from "../common/utils/AppError.js";
import {
  clerkSyncSchema,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  signUpSchema,
} from "../common/validators/authSchemas.js";
import {
  getCurrentUser,
  login,
  requestPasswordReset,
  resetPassword,
  signUpPatient,
  syncClerkUser,
} from "../services/authService.js";
import { getApplicationRoleMfaState, getRoleMfaState } from "../security/mfaPolicy.js";
import { getApplicationMfaStatus } from "../services/applicationMfaService.js";
import { isApplicationMfaAuthorizationEnabled } from "../middleware/auth.js";
import { requireActiveClerkSession } from "../security/clerkSessionStatus.js";
import { markClerkSyncStage } from "../security/clerkSyncTrace.js";
import { alertForAdminSignIn } from "../services/adminNotificationService.js";

async function recordAdminSignIn(user, sessionId) {
  if (user.role !== "ADMIN") return;
  await alertForAdminSignIn({ userId: user.id, sessionId }).catch((error) => {
    console.error("Unable to record administrator sign-in.", error);
  });
}

export async function signUp(req, res) {
  const input = signUpSchema.parse(req.body);
  const result = await signUpPatient(input);

  res.status(201).json({
    message: "Patient account created successfully.",
    ...result,
  });
}

export async function logIn(req, res) {
  const input = loginSchema.parse(req.body);
  const result = await login(input);
  await recordAdminSignIn(result.user, randomUUID());

  res.json({
    message: "Login successful.",
    ...result,
  });
}

export function createClerkSync({
  clerkConfigured = clerkEnv.isConfigured,
  getClerkAuth = getAuth,
  getClerkUser = (userId) => clerkClient.users.getUser(userId),
  syncUser = syncClerkUser,
  applicationMfaEnabled = isApplicationMfaAuthorizationEnabled,
  getApplicationStatus = getApplicationMfaStatus,
  verifyClerkSession = requireActiveClerkSession,
} = {}) {
  return async function syncClerkRequest(req, res) {
    markClerkSyncStage(req, "session");
    if (!clerkConfigured) {
      throw new AppError("Clerk authentication is not configured.", 503);
    }

    if (!req.headers.authorization?.startsWith("Bearer ")) {
      throw new AppError("Clerk authentication is required.", 401);
    }

    const clerkAuth = getClerkAuth(req, { acceptsToken: "session_token" });
    const { isAuthenticated, userId } = clerkAuth;
    if (!isAuthenticated || !userId || !clerkAuth.sessionId) {
      throw new AppError("Clerk authentication is required.", 401);
    }

    const mfaMode = applicationMfaEnabled() ? "application" : "clerk";
    const clientMfaMode = req.headers["x-eopd-mfa-mode"];
    if ((clientMfaMode && clientMfaMode !== mfaMode) ||
        (mfaMode === "application" && clientMfaMode !== mfaMode)) {
      throw new AppError("Sign-in configuration is being updated. Please try again later.", 409,
        { code: "MFA_MODE_MISMATCH" });
    }

    if (mfaMode === "application") {
      await verifyClerkSession({
        clerkUserId: userId,
        clerkSessionId: clerkAuth.sessionId,
        request: req,
      });
    }

    markClerkSyncStage(req, "clerk-user");
    const clerkUser = await getClerkUser(userId);
    markClerkSyncStage(req, "input");
    const input = clerkSyncSchema.parse(req.body);
    const result = await syncUser(clerkUser, {
      mode: input.mode,
      onStage: (stage) => markClerkSyncStage(req, stage),
    });
    markClerkSyncStage(req, "mfa");
    const mfa = mfaMode === "application"
      ? getApplicationRoleMfaState(result.user.role,
        await getApplicationStatus({
          userId: result.user.id,
          clerkSessionId: clerkAuth.sessionId,
        }))
      : getRoleMfaState({
        auth: clerkAuth,
        role: result.user.role,
        totpEnabled: clerkUser.totpEnabled,
      });

    if (!mfa.accessBlocked) await recordAdminSignIn(result.user, clerkAuth.sessionId);

    markClerkSyncStage(req, "response");
    res.json({
      message: "Clerk sign-in successful.",
      mfaMode,
      ...result,
      user: { ...result.user, mfa },
    });
  };
}

export const clerkSync = createClerkSync();

export async function forgotPassword(req, res) {
  const { email } = forgotPasswordSchema.parse(req.body);
  const result = await requestPasswordReset(email);

  res.json({
    message:
      "If an account exists for that email, password reset instructions have been created.",
    ...result,
  });
}

export async function updatePassword(req, res) {
  const input = resetPasswordSchema.parse(req.body);
  await resetPassword(input);

  res.json({ message: "Password updated successfully." });
}

export async function currentUser(req, res) {
  const result = await getCurrentUser(req.auth.userId);
  res.json(result);
}
