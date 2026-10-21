import { Router, json } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { nonceInputSchema } from "./contracts.js";

const cookieName = "__Host-eopd_lan";
const cookieOptions = { httpOnly: true, secure: true, sameSite: "strict", path: "/" };
export const localToken = cookie => cookie?.match(/(?:^|;\s*)__Host-eopd_lan=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
const tokenFrom = req => localToken(req.headers.cookie);
const proofSchema = z.object({ nonceId: z.string().uuid(), nonce: z.string().length(43), signature: z.string().min(1).max(150) }).strict();
const challengeInput = z.object({ deviceId: z.string().uuid(), doctorId: z.string().uuid(), publicKey: z.record(z.string(), z.unknown()) }).strict();
const redeemInput = z.object({ challengeId: z.string().uuid(), code: z.string().length(43), deviceProof: z.string().max(150) }).strict();

export function localRequest(req, data = null) {
  const proof = proofSchema.parse(req.body.proof);
  return { token: tokenFrom(req), csrf: req.get("X-LAN-CSRF"), ...proof, method: req.method, path: req.originalUrl, body: data };
}

export function createLocalAccessRouter({ access, origin }) {
  const router = Router({ caseSensitive: true, strict: true });
  router.use((req, res, next) => {
    if (req.method !== "POST" || req.headers.origin !== origin || !req.is("application/json") || req.originalUrl.includes("?")) {
      return res.status(403).json({ code: "LAN_ORIGIN_CSRF_REQUIRED" });
    }
    next();
  });
  router.use(rateLimit({ windowMs: 60000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false }));
  router.use(json({ limit: "16kb" }));
  const enrollmentLimit = rateLimit({ windowMs: 60000, limit: 8, standardHeaders: "draft-8", legacyHeaders: false });
  router.post("/challenge", enrollmentLimit, async (req, res) => res.json(await access.challenge(challengeInput.parse(req.body))));
  router.post("/redeem", enrollmentLimit, async (req, res) => {
    const result = await access.redeem({ ...redeemInput.parse(req.body), previousToken: tokenFrom(req) });
    res.cookie(cookieName, result.token, { ...cookieOptions, maxAge: Math.max(0, result.expiresAt - Date.now()) });
    res.json({ csrf: result.csrf, sessionId: result.sessionId, userId: result.userId, expiresAt: result.expiresAt });
  });
  router.post("/nonce", async (req, res) => res.json(await access.nonce({
    ...nonceInputSchema.parse(req.body), token: tokenFrom(req), csrf: req.get("X-LAN-CSRF"),
  })));
  router.post("/status", async (req, res) => {
    z.object({ proof: proofSchema }).strict().parse(req.body);
    res.json(await access.authorize(localRequest(req)));
  });
  router.post("/logout", async (req, res) => {
    z.object({ proof: proofSchema }).strict().parse(req.body);
    const result = await access.logout(localRequest(req));
    res.clearCookie(cookieName, cookieOptions); res.json(result);
  });
  router.use((_error, _req, res, _next) => res.status(403).json({ code: "LAN_PREPARATION_OR_ACCESS_REQUIRED" }));
  return router;
}
