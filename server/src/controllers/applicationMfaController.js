import { z } from "zod";
import {
  beginApplicationMfaEnrollment,
  confirmApplicationMfaEnrollment,
  getApplicationMfaStatus,
  revokeCurrentApplicationMfaSession,
  verifyApplicationMfaCode,
  verifyApplicationMfaRecoveryCode,
  verifyApplicationMfaStepUp,
} from "../services/applicationMfaService.js";
import { requestAuditContext, writeAuditTrail } from "../services/auditService.js";

const codeSchema = z.object({ code: z.string().regex(/^[0-9]{6}$/) });
const recoveryCodeSchema = z.object({ code: z.string().trim().min(16).max(31) });

async function runAuditedMfaAction(req, action, work) {
  const context = requestAuditContext(req);
  try {
    return await work(context);
  } catch (error) {
    await writeAuditTrail({
      ...context,
      action: `${action}_FAILED`,
      outcome: "FAILED",
      entityType: "USER_MFA",
      entityId: req.auth.userId,
      newValues: { statusCode: error.statusCode ?? 500 },
    });
    req.auditFailureRecorded = true;
    throw error;
  }
}

export async function mfaStatus(req, res) {
  const status = await getApplicationMfaStatus(req.auth);
  res.json({
    required: req.auth.role !== "PATIENT",
    ...status,
  });
}

export async function mfaRevoke(req, res) {
  const result = await revokeCurrentApplicationMfaSession({
    userId: req.auth.userId,
    clerkSessionId: req.auth.clerkSessionId,
    auditContext: requestAuditContext(req),
  });
  res.json(result);
}

export async function mfaEnroll(req, res) {
  const result = await runAuditedMfaAction(req, "MFA_ENROLL", (auditContext) =>
    beginApplicationMfaEnrollment({
      userId: req.auth.userId,
      email: req.auth.email,
      auditContext,
    }));
  res.status(201).json(result);
}

export async function mfaConfirm(req, res) {
  const result = await runAuditedMfaAction(req, "MFA_CONFIRM", (auditContext) => {
    const { code } = codeSchema.parse(req.body);
    return confirmApplicationMfaEnrollment({
      userId: req.auth.userId,
      clerkSessionId: req.auth.clerkSessionId,
      code,
      auditContext,
    });
  });
  res.json(result);
}

export async function mfaVerify(req, res) {
  await runAuditedMfaAction(req, "MFA_VERIFY", (auditContext) => {
    const { code } = codeSchema.parse(req.body);
    return verifyApplicationMfaCode({
      userId: req.auth.userId,
      clerkSessionId: req.auth.clerkSessionId,
      code,
      auditContext,
    });
  });
  res.json({ verified: true });
}

export async function mfaRecover(req, res) {
  await runAuditedMfaAction(req, "MFA_RECOVERY", (auditContext) => {
    const { code } = recoveryCodeSchema.parse(req.body);
    return verifyApplicationMfaRecoveryCode({
      userId: req.auth.userId,
      clerkSessionId: req.auth.clerkSessionId,
      code,
      auditContext,
    });
  });
  res.json({ verified: true });
}

export async function mfaStepUp(req, res) {
  await runAuditedMfaAction(req, "MFA_STEP_UP", (auditContext) => {
    const { code } = codeSchema.parse(req.body);
    return verifyApplicationMfaStepUp({
      userId: req.auth.userId,
      clerkSessionId: req.auth.clerkSessionId,
      code,
      auditContext,
    });
  });
  res.json({ verified: true });
}
