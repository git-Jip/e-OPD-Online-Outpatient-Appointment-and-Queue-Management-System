import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";

// Import the actual router without loading private local configuration or
// allowing any request in this test to reach a database or an auth provider.
process.env.DOTENV_CONFIG_PATH = fileURLToPath(new URL("./missing-test-environment", import.meta.url));
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:1/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
process.env.STORAGE_DRIVER = "local";
process.env.EOPD_OFFSITE_BACKUP_RELEASE = "disabled";
process.env.EOPD_APPLICATION_MFA_RELEASE = "enabled";
process.env.EOPD_APPLICATION_MFA_LOCAL_PROBE = "enabled";
process.env.EOPD_APPLICATION_MFA_PROBE_TOKEN = "test-only-local-probe-token-with-32-characters";

const { authRouter, sessionSyncLimiter } = await import("../../src/routes/authRoutes.js");
const { errorHandler } = await import("../../src/middleware/errorHandler.js");
const { authenticateMfaIdentity } = await import("../../src/middleware/auth.js");
const { limitApplicationMfaAttempts } = await import("../../src/security/applicationMfaAttemptBudget.js");

test("session synchronization, credentials, and MFA keep independent attempt budgets", async () => {
  const app = express();
  // This fixture is the only trusted proxy; the test chooses two documented
  // addresses to prove budget independence in both directions without waiting.
  app.set("trust proxy", 1);
  app.use(express.json());
  // Exercise the production limiter with successful fixture responses without
  // reaching account writes or the external identity provider.
  app.post("/api/auth/fixture-session-sync", sessionSyncLimiter, (_req, res) => res.json({ synchronized: true }));
  app.use("/api/auth", authRouter);
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${server.address().port}/api/auth`;
  const request = (path, method = "GET", address = "192.0.2.10") => fetch(`${origin}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Forwarded-For": address,
      "x-eopd-mfa-probe-token": process.env.EOPD_APPLICATION_MFA_PROBE_TOKEN,
    },
    ...(method === "POST" ? { body: "{}" } : {}),
  });
  const credentialPaths = ["/password-login", "/login", "/signup", "/forgot-password", "/reset-password", "/personnel/setup-password"];
  const credentialStatus = (path) => path === "/personnel/setup-password" ? 503 : 400;
  const readPaths = ["/me", "/sessions", "/mfa/status"];
  try {
    for (let index = 0; index < 75; index += 1) {
      const path = readPaths[index % readPaths.length];
      const response = await request(path);
      assert.equal(response.status, path === "/mfa/status" ? 503 : 401,
        `Session polling request ${index + 1} to ${path} must not be rate-limited`);
      await response.arrayBuffer();
    }
    for (let index = 0; index < 75; index += 1) {
      const response = await request("/fixture-session-sync", "POST");
      assert.equal(response.status, 200,
        `Successful synchronization ${index + 1} must not consume the failed-session budget`);
      await response.arrayBuffer();
    }
    for (let index = 0; index < 50; index += 1) {
      const path = credentialPaths[index % credentialPaths.length];
      const response = await request(path, "POST");
      assert.equal(response.status, credentialStatus(path),
        `Credential attempt ${index + 1} must still reach its real authentication or input check`);
      await response.arrayBuffer();
    }
    for (const path of credentialPaths) {
      const blocked = await request(path, "POST");
      assert.equal(blocked.status, 429, `${path} must share the exhausted sign-in budget`);
      assert.match(blocked.headers.get("content-type"), /application\/json/);
      assert.ok(Number(blocked.headers.get("retry-after")) > 0,
        "A blocked request must tell the browser when it can retry");
      const body = await blocked.json();
      assert.match(body.message, /too many.*sign.in/i);
      assert.equal(body.details.code, "AUTH_ATTEMPT_LIMIT");
    }
    const afterCredentialLimit = await request("/fixture-session-sync", "POST");
    assert.equal(afterCredentialLimit.status, 200,
      "Exhausting credential attempts must not block a successful session synchronization");
    await afterCredentialLimit.arrayBuffer();
    for (let index = 0; index < 50; index += 1) {
      const response = await request("/supabase/sync", "POST");
      assert.equal(response.status, 401,
        `Failed synchronization ${index + 1} must keep its own allowance and reach token verification`);
      await response.arrayBuffer();
    }
    const blockedSync = await request("/supabase/sync", "POST");
    assert.equal(blockedSync.status, 429, "The 51st failed synchronization must still be blocked");
    const retryAfter = Number(blockedSync.headers.get("retry-after"));
    assert.ok(retryAfter > 0 && retryAfter <= 900);
    const syncBody = await blockedSync.json();
    assert.equal(syncBody.message, "Account access is temporarily busy. Please try again shortly.");
    assert.equal(syncBody.details.code, "AUTH_SYNC_LIMIT");
    assert.ok(Number.isInteger(syncBody.details.retryAfterSeconds));
    assert.ok(syncBody.details.retryAfterSeconds > 0 && syncBody.details.retryAfterSeconds <= 900);
    assert.ok(Math.abs(syncBody.details.retryAfterSeconds - retryAfter) <= 1,
      "The response body must expose the actual remaining window to cross-origin clients");
    for (const path of readPaths) {
      const response = await request(path);
      assert.equal(response.status, path === "/mfa/status" ? 503 : 401,
        `An exhausted sign-in budget must not block ${path}`);
      await response.arrayBuffer();
    }
    for (const path of ["/session/revoke", "/sessions/revoke-all"]) {
      const response = await request(path, "POST");
      assert.equal(response.status, 503,
        `An exhausted sign-in budget must not replace the identity check on ${path}`);
      await response.arrayBuffer();
    }
    const mfaPaths = ["/mfa/enroll", "/mfa/confirm", "/mfa/verify", "/mfa/recover", "/mfa/step-up", "/mfa/revoke"];
    for (let index = 0; index < 50; index += 1) {
      const path = mfaPaths[index % mfaPaths.length];
      const response = await request(path, "POST");
      assert.equal(response.status, 503,
        `MFA request ${index + 1} must have an independent IP budget and reach the identity check`);
      await response.arrayBuffer();
    }
    const blockedMfa = await request("/mfa/verify", "POST");
    assert.equal(blockedMfa.status, 429, "MFA mutations must retain a separate pre-authentication IP limit");
    assert.ok(Number(blockedMfa.headers.get("retry-after")) > 0);
    assert.match((await blockedMfa.json()).message, /too many.*authenticator/i);
    const statusAfterBlockedMfa = await request("/mfa/status");
    assert.equal(statusAfterBlockedMfa.status, 503,
      "MFA status polling must remain available after the MFA mutation budget is exhausted");
    await statusAfterBlockedMfa.arrayBuffer();
    // A second address reverses the order: failed synchronizations cannot spend
    // the password or recovery allowance either.
    for (let index = 0; index < 50; index += 1) {
      const response = await request("/supabase/sync", "POST", "192.0.2.11");
      assert.equal(response.status, 401);
      await response.arrayBuffer();
    }
    const secondBlockedSync = await request("/supabase/sync", "POST", "192.0.2.11");
    assert.equal(secondBlockedSync.status, 429);
    assert.equal((await secondBlockedSync.json()).details.code, "AUTH_SYNC_LIMIT");
    for (let index = 0; index < 50; index += 1) {
      const path = credentialPaths[index % credentialPaths.length];
      const response = await request(path, "POST", "192.0.2.11");
      assert.equal(response.status, credentialStatus(path),
        `Failed synchronization must not consume credential attempt ${index + 1}`);
      await response.arrayBuffer();
    }
    const secondBlockedCredential = await request("/password-login", "POST", "192.0.2.11");
    assert.equal(secondBlockedCredential.status, 429);
    assert.equal((await secondBlockedCredential.json()).details.code, "AUTH_ATTEMPT_LIMIT");
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("MFA mutations retain their authenticated, durable attempt budget", () => {
  for (const path of ["/mfa/enroll", "/mfa/confirm", "/mfa/verify", "/mfa/recover", "/mfa/step-up"]) {
    const route = authRouter.stack.find((layer) => layer.route?.path === path && layer.route.methods.post);
    assert.ok(route, `${path} must exist`);
    const handlers = route.route.stack.map((layer) => layer.handle);
    assert.ok(handlers.includes(authenticateMfaIdentity), `${path} must authenticate the account`);
    assert.ok(handlers.includes(limitApplicationMfaAttempts), `${path} must retain its durable attempt limit`);
    assert.ok(handlers.indexOf(authenticateMfaIdentity) < handlers.indexOf(limitApplicationMfaAttempts),
      `${path} must identify the account before reserving its attempt`);
  }
});
