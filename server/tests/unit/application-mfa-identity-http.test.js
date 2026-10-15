import assert from "node:assert/strict";
import test from "node:test";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-32-characters";

const { createAuthenticateMfaIdentity } = await import("../../src/middleware/auth.js");
const { errorHandler } = await import("../../src/middleware/errorHandler.js");

test("MFA identity binds only a valid Clerk session to its active local user", async () => {
  const app = express();
  app.use(express.json());
  let lookups = 0;
  const localUser = {
    id: "8f1805a9-149e-45b1-9c07-04258eff2b6e",
    email: "doctor@example.invalid",
    status: "ACTIVE",
    role: { code: "DOCTOR", isActive: true },
  };
  app.use((req, _res, next) => {
    const scenario = req.get("x-test-scenario") ?? "valid";
    const clerkAuth = {
      tokenType: scenario === "wrong-token-type" ? "api_key" : "session_token",
      isAuthenticated: scenario !== "signed-out",
      userId: scenario === "unlinked" ? "user_other" : "user_doctor",
      sessionId: scenario === "missing-session" ? null : `sess_${"A".repeat(24)}`,
    };
    req.auth = Object.assign(() => clerkAuth, {
      [Symbol.for("@clerk/express.auth")]: true,
    });
    next();
  });
  const authenticate = createAuthenticateMfaIdentity({
    clerkConfigured: true,
    legacyEnabled: () => false,
    verifyClerkSession: async () => {},
    async findLinkedUser(clerkUserId) {
      lookups += 1;
      if (clerkUserId !== "user_doctor") return null;
      return localUser;
    },
  });
  app.post("/identity", authenticate, (req, res) => {
    res.json({
      clerkUserId: req.auth.clerkUserId,
      clerkSessionId: req.auth.clerkSessionId,
      userId: req.auth.userId,
      role: req.auth.role,
    });
  });
  app.use(errorHandler);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  const url = `http://127.0.0.1:${server.address().port}/identity`;
  const request = async (scenario, authorized = true) => fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-test-scenario": scenario,
      ...(authorized ? { authorization: "Bearer simulated-clerk-session" } : {}),
    },
    body: JSON.stringify({ clerkSessionId: "sess_attacker_supplied" }),
  });
  try {
    assert.equal((await request("valid", false)).status, 401);
    assert.equal((await request("signed-out")).status, 401);
    assert.equal((await request("wrong-token-type")).status, 401);
    assert.equal((await request("missing-session")).status, 401);
    assert.equal((await request("unlinked")).status, 401);
    assert.equal(lookups, 1);
    localUser.status = "SUSPENDED";
    assert.equal((await request("valid")).status, 401);
    localUser.status = "ACTIVE";
    localUser.role.isActive = false;
    assert.equal((await request("valid")).status, 401);
    localUser.role.isActive = true;
    const response = await request("valid");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      clerkUserId: "user_doctor",
      clerkSessionId: `sess_${"A".repeat(24)}`,
      userId: localUser.id,
      role: "DOCTOR",
    });
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()));
  }
});
