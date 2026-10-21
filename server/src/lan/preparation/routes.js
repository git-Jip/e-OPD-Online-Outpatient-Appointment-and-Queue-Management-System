import { Router, json } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { localRequest } from "../security/routes.js";

export function createPreparationRouter({ access, store, origin, refresh, lifecycle, handover }) {
  const router = Router({ caseSensitive: true, strict: true });
  router.use((req, res, next) => req.method === "POST" && req.get("Origin") === origin && req.is("application/json") &&
    !req.originalUrl.includes("?") ? next() : res.status(403).json({ code: "LAN_ORIGIN_CSRF_REQUIRED" }));
  router.use(rateLimit({ windowMs: 60000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false }));
  router.use(json({ limit: "16kb" }));
  if (handover) router.post("/handover-status", async (req, res) => {
    // Only ownership metadata is public; clinical evidence always needs current
    // cloud authentication, even when the daily local capability has expired.
    const input = z.object({ scopeId: z.string().uuid(), epoch: z.string().regex(/^[1-9]\d*$/), operationId: z.string().uuid().optional(),
      payloadHash: z.string().regex(/^[a-f0-9]{64}$/).optional() }).strict().refine(value => Boolean(value.operationId) === Boolean(value.payloadHash)).parse(req.body);
    res.set("Cache-Control", "no-store").json(await handover.status(input));
  });
  router.post("/status", async (req, res) => {
    z.object({ proof: z.object({ nonceId: z.string().uuid(), nonce: z.string().length(43), signature: z.string().max(150) }).strict() }).strict().parse(req.body);
    res.json(await access.authorize(localRequest(req), (current, tx) => store.status(current, tx)));
  });
  if (refresh) router.post("/refresh", async (req, res) => {
    z.object({ proof: z.object({ nonceId: z.string().uuid(), nonce: z.string().length(43), signature: z.string().max(150) }).strict() }).strict().parse(req.body);
    res.json(await refresh(localRequest(req)));
  });
  if (lifecycle) router.post("/authority", async (req, res) => {
    z.object({ proof: z.object({ nonceId: z.string().uuid(), nonce: z.string().length(43), signature: z.string().max(150) }).strict() }).strict().parse(req.body);
    const expected = await access.authorize(localRequest(req), current => ({ scopeId: current.scope.id, epoch: String(current.scope.epoch) }));
    res.json(await lifecycle.status(expected));
  });
  router.use((_error, _req, res, _next) => res.status(403).json({ code: "LAN_VERIFIED_PREPARATION_REQUIRED" }));
  return router;
}
