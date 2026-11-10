import { randomUUID } from "node:crypto";
import {
  supabaseSyncSchema,
  forgotPasswordSchema,
  loginSchema,
  passwordLoginSchema,
  personnelInvitationPasswordSchema,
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
import { signInWithPassword } from "../services/passwordLoginService.js";
import { createInvitedPersonnelPassword } from "../services/personnelInvitationService.js";
import { auditAuthenticatedSession, auditEventKey, writeAuditTrail } from "../services/auditService.js";

export async function passwordLogin(req, res) {
  const input = passwordLoginSchema.parse(req.body);
  const result = await signInWithPassword(input);
  if (result.statusCode >= 400) {
    await writeAuditTrail({ actorUserId: null, action: "AUTH_SIGN_IN_FAILED", entityType: "USER",
      outcome: [403, 429].includes(result.statusCode) ? "DENIED" : "FAILED",
      reason: result.body.details?.code ?? "PASSWORD_SIGN_IN_FAILED",
      newValues: { accountReference: auditEventKey("password-attempt", input.email.trim().toLowerCase()), statusCode: result.statusCode },
      ipAddress: req.ip, userAgent: req.get("user-agent")?.slice(0, 500) });
  }
  if (result.retryAfter) res.set("Retry-After", String(result.retryAfter));
  res.status(result.statusCode).json(result.body);
}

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
  await auditAuthenticatedSession(req, result.user, randomUUID());
  await recordAdminSignIn(result.user, randomUUID());

  res.json({
    message: "Login successful.",
    ...result,
  });
}

export function createSupabaseSync({
  verifyIdentity = verifySupabaseAccessToken,
  syncUser = syncSupabaseUser,
  rememberSession = rememberAuthSession,
  getMfaStatus = getApplicationMfaStatus,
  auditSession = auditAuthenticatedSession,
  recordAdminSession = recordAdminSignIn,
} = {}) {
  return async function supabaseSyncHandler(req, res) {
    const token = req.headers.authorization?.startsWith("Bearer ")
      ? req.headers.authorization.slice(7)
      : null;
    const identity = await verifyIdentity(token);
    const input = supabaseSyncSchema.parse(req.body);
    const result = await syncUser(identity, input);
    await rememberSession(identity, result.user.id);
    const status = result.user.role === "PATIENT" ? {} : await getMfaStatus({
      userId: result.user.id,
      clerkSessionId: identity.sessionId,
    });
    const mfa = getApplicationRoleMfaState(result.user.role, status);
    if (!mfa.accessBlocked) {
      await auditSession(req, result.user, identity.sessionId);
      await recordAdminSession(result.user, identity.sessionId);
    }
    res.json({
      message: "Sign-in successful.",
      mfaMode: "application",
      ...result,
      user: { ...result.user, mfa },
    });
  };
}
export const supabaseSync = createSupabaseSync();

export async function setupInvitedPersonnelPassword(req, res) {
  const { password } = personnelInvitationPasswordSchema.parse(req.body);
  await createInvitedPersonnelPassword(req.auth, password);
  res.json({ message: "Password created." });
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
