import {
  clerkClient,
  getAuth,
} from "@clerk/express";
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
import { getRoleMfaState } from "../security/mfaPolicy.js";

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

  res.json({
    message: "Login successful.",
    ...result,
  });
}

export async function clerkSync(req, res) {
  if (!clerkEnv.isConfigured) {
    throw new AppError("Clerk authentication is not configured.", 503);
  }

  if (!req.headers.authorization?.startsWith("Bearer ")) {
    throw new AppError("Clerk authentication is required.", 401);
  }

  const clerkAuth = getAuth(req, {
    acceptsToken: "session_token",
  });
  const { isAuthenticated, userId } = clerkAuth;

  if (!isAuthenticated || !userId) {
    throw new AppError("Clerk authentication is required.", 401);
  }

  const clerkUser = await clerkClient.users.getUser(userId);
  const input = clerkSyncSchema.parse(req.body);
  const result = await syncClerkUser(clerkUser, { mode: input.mode });
  const mfa = getRoleMfaState({
    auth: clerkAuth,
    role: result.user.role,
    totpEnabled: clerkUser.totpEnabled,
  });

  res.json({
    message: "Clerk sign-in successful.",
    ...result,
    user: {
      ...result.user,
      mfa,
    },
  });
}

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
