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

const { authRouter } = await import("../../src/routes/authRoutes.js");
const { errorHandler } = await import("../../src/middleware/errorHandler.js");
const { authenticateMfaIdentity } = await import("../../src/middleware/auth.js");
const { limitApplicationMfaAttempts } = await import("../../src/security/applicationMfaAttemptBudget.js");

test("session reads do not spend the shared credential budget, which still blocks the 51st attempt", async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRouter);
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${server.address().port}/api/auth`;
  const request = (path, method = "GET") => fetch(`${origin}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "x-eopd-mfa-probe-token": process.env.EOPD_APPLICATION_MFA_PROBE_TOKEN,
    },
    ...(method === "POST" ? { body: "{}" } : {}),
  });
  const credentialPaths = ["/supabase/sync", "/password-login", "/login", "/signup", "/forgot-password", "/reset-password"];
  const readPaths = ["/me", "/sessions", "/mfa/status"];
  try {
    for (let index = 0; index < 75; index += 1) {
      const path = readPaths[index % readPaths.length];
      const response = await request(path);
      assert.equal(response.status, path === "/mfa/status" ? 503 : 401,
        `Session polling request ${index + 1} to ${path} must not be rate-limited`);
      await response.arrayBuffer();
    }
    for (let index = 0; index < 50; index += 1) {
      const path = credentialPaths[index % credentialPaths.length];
      const response = await request(path, "POST");
      assert.equal(response.status, path === "/supabase/sync" ? 401 : 400,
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
