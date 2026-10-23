import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { randomUUID } from "node:crypto";
import { createLocalAccessRouter } from "../../src/lan/security/routes.js";
import { createCloudPreparationRouter } from "../../src/clinic-outage/router.js";
import { createAuthenticateMfaIdentity, createRequireReverification } from "../../src/middleware/auth.js";

async function listening(app) {
  const server = app.listen(0, "127.0.0.1"); await new Promise(resolve => server.once("listening", resolve));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => server.close(resolve)) };
}
test("local handoff sets a strict host-only cookie; origin/schema/CSRF transport is scoped", async () => {
  let calls = 0;
  const access = { redeem: async input => { calls++; assert.equal(input.previousToken, undefined); return {
    token: "a".repeat(43), csrf: "b".repeat(43), sessionId: randomUUID(), expiresAt: Date.now() + 60000,
  }; } };
  const app = express(); app.use("/api/lan/v1/access", createLocalAccessRouter({ access, origin: "https://clinic.test" }));
  const server = await listening(app);
  try {
    const body = { challengeId: randomUUID(), code: "c".repeat(43), deviceProof: "synthetic" };
    const post = (origin, value = body) => fetch(`${server.base}/api/lan/v1/access/redeem`, {
      method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(value),
    });
    assert.equal((await post("https://wrong.test")).status, 403);
    assert.equal((await post("https://clinic.test", { ...body, role: "ADMIN" })).status, 403);
    const response = await post("https://clinic.test");
    assert.equal(response.status, 200);
    const cookie = response.headers.get("set-cookie");
    assert.match(cookie, /^__Host-eopd_lan=/); assert.match(cookie, /HttpOnly/); assert.match(cookie, /Secure/);
    assert.match(cookie, /SameSite=Strict/); assert.match(cookie, /Path=\//); assert.doesNotMatch(cookie, /Domain=/);
    assert.equal("token" in await response.json(), false); assert.equal(calls, 1);
  } finally { await server.close(); }
});

test("new cloud preparation boundary requires live Clerk and recent factors, refusing legacy authorization", async () => {
  let calls = 0, live = 0, mfa = true, legacy = false, firstFactor = true;
  const userId = randomUUID();
  const clerk = { isAuthenticated: true, userId: "clerk_fixture", sessionId: "sess_fixture_valid_session", has: () => firstFactor };
  const database = { userMfaFactor: { findUnique: async () => ({ confirmedAt: new Date(), version: 1 }) },
    userMfaSession: { findUnique: async () => ({ factorVersion: 1, expiresAt: new Date(Date.now() + 60000), revokedAt: null, stepUpAt: mfa ? new Date(Date.now() - 1000) : null }) } };
  const app = express(); app.use(express.json()); app.use((req, _res, next) => { req.auth = () => clerk; next(); });
  const authenticate = createAuthenticateMfaIdentity({ getClerkAuth: () => clerk, clerkConfigured: true, legacyEnabled: () => legacy,
    findLinkedUser: async () => ({ id: userId, status: "ACTIVE", role: { code: "DOCTOR", isActive: true } }), verifyClerkSession: async () => { live++; } });
  const recentProof = createRequireReverification({ getClerkAuth: () => clerk, database, legacyEnabled: () => legacy, applicationMfaEnabled: () => true });
  app.use("/api/clinic-outage/v1", createCloudPreparationRouter({ enabled: () => true, authenticate, recentProof,
    serviceFactory: async () => ({ prepare: async input => { assert.equal(input.actorId, userId); calls++; return { synthetic: true }; } }) }));
  const server = await listening(app);
  const body = { challenge: { payload: {}, signature: "synthetic" }, devicePublicKey: {}, deviceProof: "synthetic", selectedPatientIds: [randomUUID()] };
  const post = value => fetch(`${server.base}/api/clinic-outage/v1/preparations`, { method: "POST", headers: { Authorization: "Bearer fixture", "Content-Type": "application/json" }, body: JSON.stringify(value) });
  try {
    assert.equal((await post(body)).status, 200); assert.equal(live, 1);
    firstFactor = false; assert.equal((await post(body)).status, 403); firstFactor = true;
    mfa = false; assert.equal((await post(body)).status, 403);
    legacy = true; mfa = true; assert.equal((await post(body)).status, 403);
    legacy = false; assert.equal((await post({ ...body, actorId: randomUUID() })).status, 403);
    assert.equal(calls, 1);
  } finally { await server.close(); }
});
