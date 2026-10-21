import { Router, json } from "express";
import rateLimit from "express-rate-limit";
import { MAX_SYNC_BYTES } from "../lan/sync/contracts.js";

export function createCloudSyncRouter({ enabled, serviceFactory }) {
  const router = Router();
  router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); return enabled() ? next() : res.status(503).json({ code: "LAN_SYNC_DISABLED" }); });
  router.use(rateLimit({ windowMs: 60000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false }));
  router.use(json({ limit: MAX_SYNC_BYTES }));
  for (const action of ["submit", "status"]) router.post(`/${action}`, async (req, res) => res.json(await (await serviceFactory())[action](req.body)));
  router.use((error, _req, res, _next) => res.status(error.type === "entity.too.large" ? 413 : 403).json({ code: "LAN_SYNC_REFUSED" }));
  return router;
}
