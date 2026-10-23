import { Router, json } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { localRequest } from "../security/routes.js";
import { queueCommandSchema, operationQuerySchema } from "./contracts.js";

const proof = z.object({ nonceId: z.string().uuid(), nonce: z.string().length(43), signature: z.string().min(1).max(150) }).strict();
export function createQueueRouter({ queue, origin }) {
  const router = Router({ caseSensitive: true, strict: true });
  router.use((req, res, next) => req.method === "POST" && req.get("Origin") === origin && req.is("application/json") &&
    !req.originalUrl.includes("?") ? next() : res.status(403).json({ code: "LAN_ORIGIN_CSRF_REQUIRED" }));
  router.use(rateLimit({ windowMs: 60000, limit: 180, standardHeaders: "draft-8", legacyHeaders: false }));
  router.use(json({ limit: "16kb" }));
  router.post("/snapshot", async (req, res) => {
    z.object({ proof }).strict().parse(req.body);
    res.json(await queue.snapshot(localRequest(req)));
  });
  for (const [path, schema, method] of [["/command", queueCommandSchema, "command"], ["/operation", operationQuerySchema, "operation"]]) {
    router.post(path, async (req, res) => {
      const { data } = z.object({ proof, data: schema }).strict().parse(req.body);
      res.json(await queue[method](localRequest(req, data), data));
    });
  }
  router.use((error, _req, res, _next) => {
    const status = error.statusCode === 409 || ["P2002", "P2034"].includes(error.code) ? 409
      : error instanceof z.ZodError || error.type === "entity.too.large" ? 422 : /^P\d{4}$/.test(error.code ?? "") ? 503 : 403;
    const responses = {
      409: ["LAN_QUEUE_CONFLICT", "The clinic record changed or is paused. Refresh before trying again."],
      422: ["LAN_INPUT_INVALID", "Check the entered information and field limits before saving."],
      503: ["LAN_SAVE_NOT_CONFIRMED", "The clinic server did not confirm this save. Check the saved result before retrying."],
      403: ["LAN_QUEUE_ACCESS_REQUIRED", "Verified prepared access is required."],
    };
    const [code, message] = responses[status];
    res.status(status).json({ code, message });
  });
  return router;
}
