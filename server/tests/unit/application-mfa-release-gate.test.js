import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-32-characters";
process.env.EOPD_APPLICATION_MFA_RELEASE = "enabled";
delete process.env.EOPD_APPLICATION_MFA_LOCAL_PROBE;

const {
  authRouter,
  isApplicationMfaRouteAvailable,
  isLocalApplicationMfaProbeEnabled,
} = await import("../../src/routes/authRoutes.js");
const { errorHandler } = await import("../../src/middleware/errorHandler.js");

test("MFA routes reject every request before authentication or factor mutation", async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRouter);
  app.use(errorHandler);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  try {
    const address = server.address();
    for (const [method, path] of [
      ["GET", "status"],
      ["POST", "enroll"],
      ["POST", "confirm"],
      ["POST", "verify"],
      ["POST", "recover"],
      ["POST", "step-up"],
    ]) {
      const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/mfa/${path}`, {
        method,
        headers: { authorization: "Bearer deliberately-invalid", "content-type": "application/json" },
        ...(method === "POST" ? { body: JSON.stringify({ code: "123456" }) } : {}),
      });
      assert.equal(response.status, 503, `${method} ${path}`);
      assert.deepEqual(await response.json(), {
        message: "Authenticator setup is not available yet.",
      });
    }
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("MFA endpoints open only for an explicit local probe, never production", () => {
  const token = "fictional-local-probe-token-1234567890";
  const localRequest = {
    socket: { localAddress: "127.0.0.1", remoteAddress: "127.0.0.1" },
    get: () => token,
  };
  const enabled = {
    NODE_ENV: "test", EOPD_APPLICATION_MFA_RELEASE: "enabled",
    EOPD_APPLICATION_MFA_LOCAL_PROBE: "enabled",
    EOPD_APPLICATION_MFA_PROBE_TOKEN: token,
  };
  assert.equal(isLocalApplicationMfaProbeEnabled(localRequest, enabled), true);
  for (const config of [
    { ...enabled, EOPD_APPLICATION_MFA_RELEASE: "disabled" },
    { ...enabled, EOPD_APPLICATION_MFA_LOCAL_PROBE: "disabled" },
    { ...enabled, EOPD_APPLICATION_MFA_PROBE_TOKEN: "short" },
    { ...enabled, NODE_ENV: "production" },
  ]) {
    assert.equal(isLocalApplicationMfaProbeEnabled(localRequest, config), false);
  }
  for (const request of [
    { ...localRequest, socket: { localAddress: "0.0.0.0", remoteAddress: "127.0.0.1" } },
    { ...localRequest, socket: { localAddress: "127.0.0.1", remoteAddress: "10.0.0.12" } },
    { ...localRequest, get: () => "wrong-local-probe-token-123456789" },
    { ...localRequest, get: () => "é".repeat(token.length) },
    { ...localRequest, get: () => undefined },
  ]) {
    assert.equal(isLocalApplicationMfaProbeEnabled(request, enabled), false);
  }
});

test("production routes require the release flag and reject local probe settings", () => {
  const request = {
    socket: { localAddress: "10.0.0.2", remoteAddress: "203.0.113.10" },
    get: () => undefined,
  };
  const production = { NODE_ENV: "production", EOPD_APPLICATION_MFA_RELEASE: "enabled" };
  assert.equal(isApplicationMfaRouteAvailable(request, production), true);
  for (const config of [
    { ...production, EOPD_APPLICATION_MFA_RELEASE: "disabled" },
    { ...production, EOPD_APPLICATION_MFA_RELEASE: undefined },
    { ...production, EOPD_APPLICATION_MFA_LOCAL_PROBE: "enabled" },
    { ...production, EOPD_APPLICATION_MFA_PROBE_TOKEN: "fictional-probe-token" },
  ]) {
    assert.equal(isApplicationMfaRouteAvailable(request, config), false);
  }
  assert.equal(isApplicationMfaRouteAvailable(request, {
    NODE_ENV: "test", EOPD_APPLICATION_MFA_RELEASE: "enabled",
  }), false);
});

test("a production release rejects an invalid Clerk session at the identity boundary", () => {
  const serverDir = fileURLToPath(new URL("../../", import.meta.url));
  const probe = `
    import express from "express";
    import { authRouter } from "./src/routes/authRoutes.js";
    import { errorHandler } from "./src/middleware/errorHandler.js";
    const app = express();
    app.use((req, _res, next) => {
      req.auth = Object.assign(() => ({ isAuthenticated: false }), {
        [Symbol.for("@clerk/express.auth")]: true,
      });
      next();
    });
    app.use("/api/auth", authRouter);
    app.use(errorHandler);
    const server = await new Promise((resolve) => {
      const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
    });
    try {
      const response = await fetch("http://127.0.0.1:" + server.address().port + "/api/auth/mfa/status", {
        headers: { authorization: "Bearer deliberately-invalid" },
      });
      const body = await response.json();
      if (response.status !== 401 || body.message !== "Your Clerk session is invalid or expired.") {
        throw new Error("Expected Clerk identity denial, got " + response.status + ": " + body.message);
      }
    } finally {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  `;
  const command = spawnSync(process.execPath, ["--input-type=module", "--eval", probe], {
    cwd: serverDir,
    env: {
      ...process.env,
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://fictional:fictional@127.0.0.1:5432/fictional",
      JWT_SECRET: "fictional-jwt-secret-with-32-characters",
      BACKUP_ENCRYPTION_KEY: "fictional-backup-key-with-32-characters",
      STORAGE_DRIVER: "supabase",
      SUPABASE_URL: "https://synthetic-storage.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "synthetic-storage-key-never-used",
      CLERK_PUBLISHABLE_KEY: "pk_live_abcdefghijk",
      CLERK_SECRET_KEY: "sk_live_abcdefghijk",
      EOPD_APPLICATION_MFA_RELEASE: "enabled",
      EOPD_APPLICATION_MFA_LOCAL_PROBE: "",
      EOPD_APPLICATION_MFA_PROBE_TOKEN: "",
    },
    encoding: "utf8",
  });
  assert.equal(command.status, 0, command.stderr);
});

test("local probe reaches Clerk identity middleware without executing an MFA action", async () => {
  const previous = {
    flag: process.env.EOPD_APPLICATION_MFA_LOCAL_PROBE,
    token: process.env.EOPD_APPLICATION_MFA_PROBE_TOKEN,
  };
  const token = "fictional-local-probe-token-1234567890";
  process.env.EOPD_APPLICATION_MFA_LOCAL_PROBE = "enabled";
  process.env.EOPD_APPLICATION_MFA_PROBE_TOKEN = token;
  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRouter);
  app.use(errorHandler);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/auth/mfa/status`;
    const withoutToken = await fetch(url);
    assert.equal(withoutToken.status, 503);
    const response = await fetch(url, { headers: { "x-eopd-mfa-probe-token": token } });
    const body = await response.json();
    assert.notEqual(body.message, "Authenticator setup is not available yet.");
    assert.ok([401, 503].includes(response.status));
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (previous.flag === undefined) delete process.env.EOPD_APPLICATION_MFA_LOCAL_PROBE;
    else process.env.EOPD_APPLICATION_MFA_LOCAL_PROBE = previous.flag;
    if (previous.token === undefined) delete process.env.EOPD_APPLICATION_MFA_PROBE_TOKEN;
    else process.env.EOPD_APPLICATION_MFA_PROBE_TOKEN = previous.token;
  }
});
