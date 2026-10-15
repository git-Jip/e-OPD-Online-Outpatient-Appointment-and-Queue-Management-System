import assert from "node:assert/strict";
import test from "node:test";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-32-characters";

const { createAuthenticate, createRequireReverification } = await import("../../src/middleware/auth.js");
const { errorHandler } = await import("../../src/middleware/errorHandler.js");

const userId = "8f1805a9-149e-45b1-9c07-04258eff2b6e";
const sessionId = `sess_${"A".repeat(24)}`;

test("sensitive handler runs only after recent Clerk first factor and app TOTP", async () => {
  let role = "DOCTOR";
  let enrolled = true;
  let stepUpAt = null;
  let appEnabled = true;
  let sideEffects = 0;
  const database = {
    user: {
      async findUnique() {
        return { id: userId, status: "ACTIVE", role: { code: role, isActive: true } };
      },
    },
    userMfaFactor: {
      async findUnique() {
        return enrolled ? { confirmedAt: new Date(), version: 1 } : null;
      },
    },
    userMfaSession: {
      async findUnique() {
        return { factorVersion: 1, expiresAt: new Date(Date.now() + 60_000),
          revokedAt: null, stepUpAt };
      },
    },
  };
  const getClerkAuth = (req, options) => {
    assert.deepEqual(options, { acceptsToken: "session_token" });
    return req.auth();
  };
  const options = {
    database,
    getClerkAuth,
    legacyEnabled: () => false,
    applicationMfaEnabled: () => appEnabled,
    verifyClerkSession: async () => {},
  };
  const app = express();
  app.use((req, _res, next) => {
    const firstFactorFresh = req.get("x-first-factor") === "fresh";
    const clerkMfaFresh = req.get("x-clerk-mfa") === "fresh";
    const auth = {
      isAuthenticated: true,
      userId: "user_verified",
      sessionId,
      factorVerificationAge: clerkMfaFresh ? [0, 0] : [0, -1],
      has({ reverification }) {
        return typeof reverification === "string" ? clerkMfaFresh :
          reverification.level === "first_factor" && firstFactorFresh;
      },
    };
    req.auth = () => auth;
    next();
  });
  app.post("/sensitive",
    createAuthenticate({ ...options, clerkConfigured: true }),
    createRequireReverification(options),
    (_req, res) => { sideEffects += 1; res.status(204).end(); });
  app.use(errorHandler);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  const url = `http://127.0.0.1:${server.address().port}/sensitive`;
  const request = async (headers = {}) => {
    const before = sideEffects;
    const response = await fetch(url, {
      method: "POST",
      headers: { authorization: "Bearer simulated-clerk-session", ...headers },
    });
    assert.equal(sideEffects - before, response.status === 204 ? 1 : 0);
    return response;
  };
  try {
    stepUpAt = new Date();
    const noFirstFactor = await request();
    assert.equal(noFirstFactor.status, 403);
    assert.deepEqual((await noFirstFactor.json()).clerk_error.metadata.reverification,
      { afterMinutes: 10, level: "first_factor" });

    stepUpAt = null;
    assert.equal((await request({ "x-first-factor": "fresh" })).status, 403);
    stepUpAt = new Date(Date.now() - 11 * 60_000);
    assert.equal((await request({ "x-first-factor": "fresh" })).status, 403);
    stepUpAt = new Date();
    assert.equal((await request({ "x-first-factor": "fresh" })).status, 204);

    role = "PATIENT";
    enrolled = false;
    stepUpAt = null;
    assert.equal((await request()).status, 403, "patient without MFA needs first factor");
    assert.equal((await request({ "x-first-factor": "fresh" })).status, 204);
    enrolled = true;
    assert.equal((await request({ "x-first-factor": "fresh" })).status, 403);
    stepUpAt = new Date();
    assert.equal((await request()).status, 204,
      "patient with MFA needs recent app factor instead of first-factor recheck");
    assert.equal((await request({ "x-first-factor": "fresh" })).status, 204);

    role = "DOCTOR";
    appEnabled = false;
    assert.equal((await request()).status, 403, "old Clerk gate stays active");
    assert.equal((await request({ "x-clerk-mfa": "fresh" })).status, 204);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()));
  }
});
