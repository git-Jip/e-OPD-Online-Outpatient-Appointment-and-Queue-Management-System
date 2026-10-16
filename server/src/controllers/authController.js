import {
  clerkClient,
  getAuth,
} from "@clerk/express";
import { clerkEnv } from "../config/env.js";
import {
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
import { createClerkSyncHandler } from "../security/clerkSyncHandler.js";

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

export const clerkSync = createClerkSyncHandler({
  isConfigured: () => clerkEnv.isConfigured,
  getSessionAuth: getAuth,
  fetchClerkUser: (userId) => clerkClient.users.getUser(userId),
  syncUser: syncClerkUser,
  getMfaState: getRoleMfaState,
});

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
