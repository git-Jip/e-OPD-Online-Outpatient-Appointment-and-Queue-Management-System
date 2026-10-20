import { Router } from "express";
import { isOfflineClinicReleaseEnabled } from "../config/offlineClinic.js";
import { getOfflineRolePolicy } from "../security/offlineClinicPolicy.js";
import { requireReverification } from "../middleware/auth.js";
import { createOfflineControllers } from "../controllers/offlinePreparationController.js";
import { rateLimit } from "express-rate-limit";
import { authorizeOfflinePersonnel } from "../services/offlinePersonnelService.js";
import { prisma } from "../config/prisma.js";
import { createOfflineCaptureControllers } from "../controllers/offlineCaptureController.js";
import { createOfflineDiagnosisControllers } from "../controllers/offlineDiagnosisController.js";
import { createOfflineReviewControllers } from "../controllers/offlineReviewController.js";
import { createOfflineQueueResumeControllers } from "../controllers/offlineQueueResumeController.js";
import { requireActiveClerkSession } from "../security/clerkSessionStatus.js";
import { hasCurrentClerkFactor } from "../security/offlineMfaAssurance.js";

export function createOfflineRouter({ authenticate, reverify = requireReverification, controllers = createOfflineControllers(), database = prisma,
  captureControllers = createOfflineCaptureControllers(), diagnosisControllers = createOfflineDiagnosisControllers(),
  reviewControllers = createOfflineReviewControllers(), queueResumeControllers = createOfflineQueueResumeControllers(),
  verifyClerkSession = requireActiveClerkSession }) {
  const router = Router();
  router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  router.use(authenticate);
  router.use(async (req, _res, next) => {
    if (hasCurrentClerkFactor(req.auth, req.auth.clerkSessionId)) {
      // Clerk's signed JWT can outlive a revoked session. Check live status
      // before accepting its MFA assurance for any offline authority.
      await verifyClerkSession({ clerkUserId: req.auth.clerkUserId,
        clerkSessionId: req.auth.clerkSessionId, request: req, database });
    }
    next();
  });
  router.get("/policy", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({
      ...getOfflineRolePolicy(req.auth.role),
      releaseEnabled: isOfflineClinicReleaseEnabled(),
      // Server preparation still cannot establish local durable readiness.
      preparationAvailable: controllers.preparationAvailable(),
    });
  });
  // The policy response is descriptive; every authority/key endpoint also
  // verifies the current operational permission and active personnel profile.
  const authorize = async (req, _res, next) => {
    getOfflineRolePolicy(req.auth.role);
    await database.$transaction((tx) => authorizeOfflinePersonnel(tx, req.auth, new Date()));
    next();
  };
  const limit = rateLimit({ windowMs: 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false,
    keyGenerator: (req) => req.auth.userId, message: { message: "Too many offline preparation requests. Try again shortly." } });
  const gates = [authorize, limit];
  router.get("/keys", gates, controllers.publicKeys);
  router.get("/preparation-options", gates, controllers.preparationOptions);
  router.post("/patients/search", gates, controllers.patientCandidates);
  router.post("/preparation-queue-session", gates, controllers.ensurePreparationQueueSession);
  router.post("/devices/challenges", gates, controllers.deviceChallenge);
  router.post("/devices/enroll", gates, controllers.enrollDevice);
  router.get("/devices/:deviceId", gates, controllers.deviceStatus);
  router.post("/devices/:deviceId/drain-access", gates, reverify, controllers.drainAccess);
  router.post("/vaults", gates, controllers.escrow);
  router.post("/vaults/:vaultId/abandon", gates, controllers.abandonVault);
  router.post("/preparations", gates, controllers.prepare);
  router.post("/preparations/:preparationId/activate", gates, controllers.activate);
  router.post("/vaults/:vaultId/recovery-challenges", gates, reverify, controllers.recoveryChallenge);
  router.post("/vaults/:vaultId/recover", gates, reverify, controllers.recover);
  router.post("/actions", gates, captureControllers.receive);
  router.get("/actions/:actionId", gates, captureControllers.status);
  router.get("/histories", gates, diagnosisControllers.list);
  router.post("/histories/:historyId/diagnosis", gates, diagnosisControllers.create);
  router.get("/review", gates, reviewControllers.list);
  router.get("/review/:actionId", gates, reviewControllers.detail);
  router.post("/review/:actionId/resolutions", gates, reviewControllers.resolve);
  router.get("/queue-resume/:actionId", gates, queueResumeControllers.proposal);
  router.post("/queue-resume", gates, queueResumeControllers.confirm);
  return router;
}
