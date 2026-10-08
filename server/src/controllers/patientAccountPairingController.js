import { getAuth } from "@clerk/express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { AppError } from "../common/utils/AppError.js";
import {
  bindAccountPairingSchema,
  completeAccountPairingSchema,
  issueAccountPairingSchema,
  pairingIdParamsSchema,
  pairingTargetParamsSchema,
} from "../common/validators/patientAccountPairingSchemas.js";
import { requestAuditContext } from "../services/auditService.js";
import { completeAccountPairing } from "../services/patientAccountConnectionService.js";
import {
  bindAccountPairing,
  cancelPatientAccountPairing,
  cancelStaffAccountPairing,
  getPatientAccountPairing,
  getStaffAccountPairing,
  issueAccountPairing,
} from "../services/patientAccountPairingService.js";

const limiterOptions = {
  windowMs: 15 * 60 * 1000,
  standardHeaders: "draft-8",
  legacyHeaders: false,
};

// The default memory store is intentionally per process; expiry and entropy
// remain the proof boundary even when multiple server instances are used.
export const pairingIpLimiter = rateLimit({
  ...limiterOptions,
  limit: 60,
  keyGenerator: (req) => ipKeyGenerator(req.ip),
});
export const staffPairingIssueLimiter = rateLimit({
  ...limiterOptions,
  limit: 10,
  keyGenerator: (req) => req.auth.userId,
});
export const patientPairingBindLimiter = rateLimit({
  ...limiterOptions,
  limit: 10,
  keyGenerator: (req) => req.auth.userId,
});

export async function issueStaffPairing(req, res) {
  const { id: targetPatientId } = pairingTargetParamsSchema.parse(req.params);
  const input = issueAccountPairingSchema.parse(req.body);
  const result = await issueAccountPairing(requestAuditContext(req), {
    targetPatientId, ...input,
  });
  res.status(201).json(result);
}

export async function bindPatientPairing(req, res) {
  const input = bindAccountPairingSchema.parse(req.body);
  if (!req.auth.clerkUserId) {
    throw new AppError("Sign in with Clerk to connect your account.", 401);
  }
  const clerkAuth = getAuth(req, { acceptsToken: "session_token" });
  if (!clerkAuth.isAuthenticated ||
      clerkAuth.userId !== req.auth.clerkUserId || !clerkAuth.sessionId) {
    throw new AppError("Sign in again to connect your account.", 401);
  }
  const result = await bindAccountPairing({
    ...requestAuditContext(req),
    clerkUserId: clerkAuth.userId,
    clerkSessionId: clerkAuth.sessionId,
  }, input);
  res.json(result);
}

export async function previewStaffPairing(req, res) {
  const { id } = pairingIdParamsSchema.parse(req.params);
  res.json(await getStaffAccountPairing(requestAuditContext(req), id));
}

export async function cancelStaffPairing(req, res) {
  const { id } = pairingIdParamsSchema.parse(req.params);
  res.json(await cancelStaffAccountPairing(requestAuditContext(req), id));
}

export async function getCurrentPatientPairing(req, res) {
  res.json(await getPatientAccountPairing(req.auth.userId));
}

export async function cancelCurrentPatientPairing(req, res) {
  res.json(await cancelPatientAccountPairing(requestAuditContext(req)));
}

export async function completeStaffPairing(req, res) {
  const { id } = pairingIdParamsSchema.parse(req.params);
  const input = completeAccountPairingSchema.parse(req.body);
  res.json({ connection: await completeAccountPairing(requestAuditContext(req), id, input) });
}
