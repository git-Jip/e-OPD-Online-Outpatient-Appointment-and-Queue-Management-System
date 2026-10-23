import { randomUUID } from "node:crypto";
import {
  supabaseSyncSchema,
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
  syncSupabaseUser,
} from "../services/authService.js";
import { rememberAuthSession, verifySupabaseAccessToken } from "../security/supabaseIdentity.js";
import { getApplicationRoleMfaState } from "../security/mfaPolicy.js";
import { getApplicationMfaStatus } from "../services/applicationMfaService.js";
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

export async function supabaseSync(req, res) {
  const token = req.headers.authorization?.startsWith("Bearer ")
    ? req.headers.authorization.slice(7)
    : null;
  const identity = await verifySupabaseAccessToken(token);
  const input = supabaseSyncSchema.parse(req.body);
  const result = await syncSupabaseUser(identity, input);
  await rememberAuthSession(identity, result.user.id);
  const status = await getApplicationMfaStatus({
    userId: result.user.id,
    clerkSessionId: identity.sessionId,
  });
  const mfa = getApplicationRoleMfaState(result.user.role, status);
  if (!mfa.accessBlocked) await recordAdminSignIn(result.user, identity.sessionId);
  res.json({
    message: "Sign-in successful.",
    mfaMode: "application",
    ...result,
    user: { ...result.user, mfa },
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
