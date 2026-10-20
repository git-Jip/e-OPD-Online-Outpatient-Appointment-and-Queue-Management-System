import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { createOfflineRouter } from "../../src/routes/offlineRoutes.js";
import { createOfflineControllers } from "../../src/controllers/offlinePreparationController.js";
import { AppError } from "../../src/common/utils/AppError.js";

// Authentication uses in-memory records only; never connect to a clinic DB.
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "test-only-offline-policy-secret-with-32-characters";
const { createAuthenticate } = await import("../../src/middleware/auth.js");
const { errorHandler, notFound } = await import("../../src/middleware/errorHandler.js");

test("offline policy retains real authentication/MFA boundaries and cannot issue grants", async () => {
  const previousRelease = process.env.EOPD_OFFLINE_CLINIC_RELEASE;
  delete process.env.EOPD_OFFLINE_CLINIC_RELEASE;
  const user = { id: "local-doctor", status: "ACTIVE", role: { code: "DOCTOR", isActive: true } };
  const factor = { confirmedAt: new Date(), version: 1 };
  const session = { factorVersion: 1, revokedAt: null, expiresAt: new Date(Date.now() + 60_000) };
  let liveSession = true;
  const authenticate = createAuthenticate({
    clerkConfigured: true,
    legacyEnabled: () => false,
    applicationMfaEnabled: () => true,
    getClerkAuth: () => ({ isAuthenticated: true, userId: "user_doctor", sessionId: "sess_offline_policy_test" }),
    verifyClerkSession: async () => {
      if (!liveSession) throw new AppError("Session revoked.", 401);
    },
    database: {
      user: { findUnique: async () => user },
      userMfaFactor: { findUnique: async () => factor },
      userMfaSession: { findUnique: async () => session },
    },
  });
  const app = express();
  app.use((req, _res, next) => { req.auth = () => ({}); next(); });
  // Exercise a release switch with an explicitly unprovisioned key fixture;
  // the developer's ignored .env may have valid local offline keys.
  const controllers = createOfflineControllers({ keys: { signing: null, recovery: null } });
  app.use("/api/offline", createOfflineRouter({ authenticate, controllers }));
  app.use(notFound, errorHandler);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  const url = `http://127.0.0.1:${server.address().port}/api/offline`;
  const request = (path = "/policy", options = {}) => fetch(`${url}${path}`, {
    headers: { authorization: "Bearer simulated-clerk-session" }, ...options,
  });
  try {
    assert.equal((await request("/policy", { headers: {} })).status, 401);
    factor.confirmedAt = null;
    assert.equal((await request()).status, 403, "personnel MFA is mandatory");
    factor.confirmedAt = new Date();
    session.revokedAt = new Date();
    assert.equal((await request()).status, 403, "revoked assurance is refused");
    session.revokedAt = null;
    liveSession = false;
    assert.equal((await request()).status, 401, "revoked Clerk session is refused");
    liveSession = true;
    user.status = "SUSPENDED";
    assert.equal((await request()).status, 401);
    user.status = "ACTIVE";
    user.role.isActive = false;
    assert.equal((await request()).status, 401);
    user.role.isActive = true;
    for (const role of ["PATIENT", "ADMIN"]) {
      user.role.code = role;
      assert.equal((await request()).status, 403);
    }
    for (const role of ["OPD_STAFF", "DOCTOR_SECRETARY", "DOCTOR"]) {
      user.role.code = role;
      const response = await request("/policy?role=ADMIN&preparationAvailable=true");
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const policy = await response.json();
      assert.equal(policy.role, role);
      assert.equal(policy.releaseEnabled, false);
      assert.equal(policy.preparationAvailable, false);
      assert.equal(policy.protocolVersion, 1);
      assert.equal("grant" in policy, false);
    }
    process.env.EOPD_OFFLINE_CLINIC_RELEASE = "enabled";
    assert.equal((await (await request()).json()).preparationAvailable, false, "release flag alone cannot prepare without keys");
    for (const path of ["/prepare", "/activate", "/recovery"]) {
      assert.equal((await request(path, { method: "POST" })).status, 404);
    }
  } finally {
    if (previousRelease === undefined) delete process.env.EOPD_OFFLINE_CLINIC_RELEASE;
    else process.env.EOPD_OFFLINE_CLINIC_RELEASE = previousRelease;
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
