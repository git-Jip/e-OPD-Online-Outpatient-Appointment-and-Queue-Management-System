import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";

process.env.DOTENV_CONFIG_PATH = fileURLToPath(new URL("./missing-test-environment", import.meta.url));
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:1/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";

const { createRequireReverification } = await import("../../src/middleware/auth.js");
const { errorHandler } = await import("../../src/middleware/errorHandler.js");
const userId = "8f1805a9-149e-45b1-9c07-04258eff2b6e";
const sessionId = "3a1c62e5-b451-4d74-95d2-f1a5c0699b15";
const oldSignIn = new Date(Date.now() - 24 * 60 * 60_000);

test("sensitive actions reuse the current authenticator session without another challenge", async (t) => {
  const state = { role: "DOCTOR", enrolled: true, verified: true, stepUpAt: null,
    revokedAt: null, expiresAt: new Date(Date.now() + 60 * 60_000),
    factorVersion: 1, authenticatedAt: oldSignIn, identity: true };
  let sideEffects = 0;
  const database = {
    userMfaFactor: { async findUnique() {
      return state.enrolled ? { confirmedAt: new Date(), version: 1 } : null;
    } },
    userMfaSession: { async findUnique() {
      return state.verified ? { factorVersion: state.factorVersion, expiresAt: state.expiresAt,
        revokedAt: state.revokedAt, stepUpAt: state.stepUpAt } : null;
    } },
  };
  const app = express();
  app.post("/sensitive", (req, _res, next) => {
    // Registered authenticated-route chains are covered by the admin/profile
    // suites; this fixture isolates the shared action guard.
    req.auth = state.identity ? { userId, authSessionId: sessionId,
      role: state.role, authenticatedAt: state.authenticatedAt } : undefined;
    next();
  }, createRequireReverification({ database, legacyEnabled: () => false }),
  (_req, res) => { sideEffects += 1; res.status(204).end(); });
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  async function request() {
    const before = sideEffects;
    const response = await fetch(`http://127.0.0.1:${server.address().port}/sensitive`, { method: "POST" });
    const body = response.status === 204 ? null : await response.json();
    assert.equal(sideEffects - before, response.status === 204 ? 1 : 0);
    return { status: response.status, body };
  }
  try {
    await t.test("all roles accept an older sign-in with a verified authenticator session", async () => {
      for (const role of ["ADMIN", "DOCTOR", "DOCTOR_SECRETARY", "OPD_STAFF", "PATIENT"]) {
        state.role = role;
        for (const stepUpAt of [null, new Date(Date.now() - 24 * 60 * 60_000)]) {
          state.stepUpAt = stepUpAt;
          assert.equal((await request()).status, 204, `${role}, stepUpAt=${stepUpAt}`);
        }
      }
      assert.equal(state.authenticatedAt, oldSignIn);
    });
    await t.test("patients use their authenticated session even with historical authenticator enrollment", async () => {
      state.role = "PATIENT";
      state.enrolled = false;
      state.stepUpAt = null;
      assert.equal((await request()).status, 204);
      state.enrolled = true;
      state.verified = false;
      assert.equal((await request()).status, 204);
      state.revokedAt = new Date();
      state.expiresAt = new Date(Date.now() - 1000);
      assert.equal((await request()).status, 204);
      state.revokedAt = null;
      state.expiresAt = new Date(Date.now() + 60 * 60_000);
      state.verified = true;
    });
    await t.test("personnel require an enrolled, valid authenticator session", async () => {
      state.role = "DOCTOR";
      for (const [field, value] of [["enrolled", false], ["verified", false], ["revokedAt", new Date()],
        ["expiresAt", new Date(Date.now() - 1000)], ["factorVersion", 2]]) {
        const previous = state[field];
        state[field] = value;
        const response = await request();
        assert.equal(response.status, 403, field);
        assert.equal(response.body.details.code, "PERSONNEL_MFA_REQUIRED", field);
        state[field] = previous;
      }
    });
    await t.test("missing authenticated identity still fails before any action", async () => {
      state.identity = false;
      assert.equal((await request()).status, 401);
    });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
