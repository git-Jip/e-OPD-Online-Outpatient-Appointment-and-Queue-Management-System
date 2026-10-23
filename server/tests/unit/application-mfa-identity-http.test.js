import assert from "node:assert/strict";
import test from "node:test";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-32-characters";

const { createAuthenticateMfaIdentity } = await import("../../src/middleware/auth.js");
const { errorHandler } = await import("../../src/middleware/errorHandler.js");

test("MFA identity binds a verified Supabase session to an active local user", async () => {
  const app = express();
  const authUserId = "563f536c-378b-4724-a285-b75dd97f7927";
  const sessionId = "a9fb0da9-205b-44af-9199-d69714949a64";
  const localUser = {
    id: "8f1805a9-149e-45b1-9c07-04258eff2b6e",
    email: "doctor@example.invalid",
    status: "ACTIVE",
    role: { code: "DOCTOR", isActive: true },
  };
  let linked = true;
  let sessionRemembered = 0;
  const database = { user: { async findUnique({ where }) {
    assert.equal(where.firebaseUid, `supabase:${authUserId}`);
    return linked ? localUser : null;
  } } };
  app.post("/identity", createAuthenticateMfaIdentity({
    authConfigured: true,
    legacyEnabled: () => false,
    database,
    async verifyIdentity(token) {
      if (token !== "valid") throw Object.assign(new Error("Invalid session"), { statusCode: 401 });
      return { user: { id: authUserId }, sessionId,
        authenticatedAt: new Date() };
    },
    async rememberSession() { sessionRemembered += 1; },
  }), (req, res) => res.json(req.auth));
  app.use(errorHandler);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  const url = `http://127.0.0.1:${server.address().port}/identity`;
  const request = (token) => fetch(url, { method: "POST",
    headers: token ? { authorization: `Bearer ${token}` } : {} });
  try {
    assert.equal((await request()).status, 401);
    assert.equal((await request("invalid")).status, 401);
    linked = false;
    assert.equal((await request("valid")).status, 401);
    linked = true;
    localUser.status = "SUSPENDED";
    assert.equal((await request("valid")).status, 401);
    localUser.status = "ACTIVE";
    localUser.role.isActive = false;
    assert.equal((await request("valid")).status, 401);
    localUser.role.isActive = true;
    const response = await request("valid");
    assert.equal(response.status, 200);
    const auth = await response.json();
    assert.equal(auth.authUserId, authUserId);
    assert.equal(auth.authSessionId, sessionId);
    assert.equal(auth.userId, localUser.id);
    assert.equal(auth.role, "DOCTOR");
    assert.equal(sessionRemembered, 1);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()));
  }
});
