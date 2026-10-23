import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";

const envelope = z.object({ payload: z.record(z.string(), z.unknown()), signature: z.string().max(200) }).strict();
const prepareInput = z.object({ challenge: envelope, devicePublicKey: z.record(z.string(), z.unknown()),
  deviceProof: z.string().max(150), selectedPatientIds: z.array(z.string().uuid()).min(1).max(1000) }).strict();
const redeemInput = z.object({ code: z.string().length(43), proof: envelope, deviceProof: z.string().max(150) }).strict();

export function createCloudPreparationRouter({ enabled, authenticate, reviewAuthenticate = authenticate, recentProof, serviceFactory }) {
  const router = Router();
  router.use((_req, res, next) => enabled() ? next() : res.status(503).json({ code: "CLINIC_PREPARATION_DISABLED" }));
  const control = Router();
  control.use(rateLimit({ windowMs: 60000, limit: 1200, standardHeaders: "draft-8", legacyHeaders: false }));
  control.use((req, res, next) => Buffer.byteLength(JSON.stringify(req.body ?? null)) <= 131072 ? next() : res.sendStatus(413));
  for (const action of ["read", "arm", "seal"]) control.post(`/${action}`, async (req, res) => {
    const input = z.object({ proof: envelope }).strict().parse(req.body), service = await serviceFactory(req);
    if (!service.control) return res.status(503).json({ code: "CLINIC_CONTROLLER_DISABLED" });
    res.json(await service.control[action](input));
  });
  control.post("/ack", async (req, res) => {
    const input = z.object({ intentId: z.string().uuid(), acknowledgment: envelope }).strict().parse(req.body), service = await serviceFactory(req);
    if (!service.control) return res.status(503).json({ code: "CLINIC_CONTROLLER_DISABLED" });
    res.json(await service.control.acknowledge(input));
  });
  router.use("/control", control);
  const handoverLimit = rateLimit({ windowMs: 60000, limit: 600, standardHeaders: "draft-8", legacyHeaders: false });
  for (const action of ["prepare", "accept"]) router.post(`/handover/${action}`, handoverLimit, async (req, res) => {
    if (Buffer.byteLength(JSON.stringify(req.body ?? null)) > 16384) return res.sendStatus(413);
    const input = z.object({ proof: envelope }).strict().parse(req.body), service = await serviceFactory(req);
    if (!service.handover) return res.status(503).json({ code: "CLINIC_HANDOVER_DISABLED" });
    res.set("Cache-Control", "no-store").json(await service.handover[action](input));
  });
  const reviewLimit = rateLimit({ windowMs: 60000, limit: 240, standardHeaders: "draft-8", legacyHeaders: false });
  const scopePath = "/reconciliation/:scopeId/:epoch";
  router.get(scopePath, reviewLimit, reviewAuthenticate, async (req, res) => {
    const service = await serviceFactory(req);
    if (!service.reconciliation) return res.sendStatus(503);
    res.set("Cache-Control", "no-store").json(await service.reconciliation.summary({ userId: req.auth.userId, clerkSessionId: req.auth.clerkSessionId }, req.params));
  });
  for (const type of ["receipt", "provider"]) for (const method of ["get", "post"]) router[method](`${scopePath}/${type}/:id`, reviewLimit, reviewAuthenticate,
    ...(method === "post" ? [recentProof] : []), async (req, res) => {
      const service = await serviceFactory(req);
      if (!service.reconciliation) return res.sendStatus(503);
      res.set("Cache-Control", "no-store").json(await service.reconciliation[type]({ userId: req.auth.userId, clerkSessionId: req.auth.clerkSessionId }, req.params,
        req.params.id, method === "post" ? req.body : null));
    });
  router.use(rateLimit({ windowMs: 60000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false }));
  for (const method of ["get", "post"]) router[method]("/registration-reviews/:receiptId", reviewAuthenticate, recentProof, async (req, res) => {
    const service = await serviceFactory(req);
    if (!service.registrationReview) return res.status(503).json({ code: "CLINIC_REGISTRATION_REVIEW_DISABLED" });
    const actor = { userId: req.auth.userId, clerkSessionId: req.auth.clerkSessionId };
    res.json(method === "get" ? await service.registrationReview.detail(actor, req.params.receiptId)
      : await service.registrationReview.decide(actor, req.params.receiptId, req.body));
  });
  router.post("/preparations", authenticate, recentProof, async (req, res) => {
    const input = prepareInput.parse(req.body), service = await serviceFactory(req);
    res.json(await service.prepare({ ...input, actorId: req.auth.userId, clerkSessionId: req.auth.clerkSessionId }));
  });
  router.post("/handoffs/redeem", async (req, res) => {
    const input = redeemInput.parse(req.body), service = await serviceFactory(req);
    res.json(await service.redeem(input));
  });
  router.post("/checkpoints/read", async (req, res) => {
    const input = z.object({ proof: envelope }).strict().parse(req.body), service = await serviceFactory(req);
    res.json(await service.readCheckpoints(input));
  });
  router.use((_error, _req, res, _next) => res.status(403).json({ code: "CLINIC_PREPARATION_REFUSED" }));
  return router;
}
