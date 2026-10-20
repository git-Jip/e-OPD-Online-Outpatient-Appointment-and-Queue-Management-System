import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-32-characters";
const { createAuthenticate, createRequireReverification } = await import("../../src/middleware/auth.js");
const { createOfflineRouter } = await import("../../src/routes/offlineRoutes.js");
const { errorHandler } = await import("../../src/middleware/errorHandler.js");
const { AppError } = await import("../../src/common/utils/AppError.js");

test("offline HTTP routes retain live Clerk, personnel MFA, permissions and fresh recovery checks", async () => {
  const userId = randomUUID();
  const role = { code: "DOCTOR_SECRETARY", isActive: true, permissions: [{ permission: { code: "DOCTOR_MODULE_ACCESS" } }] };
  const user = { id: userId, firebaseUid: "clerk:user_offline_http", status: "ACTIVE", role,
    doctorSecretary: { id: randomUUID(), isActive: true, assignedDoctorId: randomUUID() } };
  const factor = { confirmedAt: new Date(), version: 1 };
  const session = { factorVersion: 1, verifiedAt: new Date(), stepUpAt: new Date(), revokedAt: null, expiresAt: new Date(Date.now() + 60_000) };
  let freshFirstFactor = true;
  let live = true;
  let handlerCalls = 0;
  const database = { $transaction: async (run) => run(database), $queryRaw: async () => [], $queryRawUnsafe: async () => [],
    user: { findUnique: async () => user }, userMfaFactor: { findUnique: async () => factor }, userMfaSession: { findUnique: async () => session },
    doctorSecretary: { findUnique: async () => user.doctorSecretary },
    doctor: { findUnique: async () => ({ user: { status: "ACTIVE", role: { code: "DOCTOR", isActive: true } } }) } };
  const getClerkAuth = (req) => ({ isAuthenticated: true, userId: "user_offline_http",
    sessionId: req.get("x-session") ?? "sess_offline_http_test", has: () => freshFirstFactor });
  const authenticate = createAuthenticate({ database, getClerkAuth, clerkConfigured: true, legacyEnabled: () => false,
    applicationMfaEnabled: () => true, verifyClerkSession: async () => { if (!live) throw new AppError("Session revoked.", 401); } });
  const reverify = createRequireReverification({ database, getClerkAuth, legacyEnabled: () => false, applicationMfaEnabled: () => true });
  const protectedHandler = (_req, res) => { handlerCalls++; res.json({ ok: true }); };
  const controllers = { preparationAvailable: () => false };
  for (const name of ["publicKeys", "preparationOptions", "patientCandidates", "ensurePreparationQueueSession", "deviceChallenge", "enrollDevice", "deviceStatus", "drainAccess", "escrow", "abandonVault", "prepare", "activate", "recoveryChallenge", "recover"]) controllers[name] = protectedHandler;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.auth = () => ({}); next(); });
  app.use("/api/offline", createOfflineRouter({ authenticate, reverify, controllers, database,
    captureControllers: { receive: protectedHandler, status: protectedHandler } }));
  app.use(errorHandler);
  const server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
  const vaultId = randomUUID();
  const request = async (path, headers = {}, method = "POST") => {
    const before = handlerCalls;
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/offline${path}`, {
      method, headers: { authorization: "Bearer simulated-clerk-session", "content-type": "application/json", ...headers },
      ...(method === "POST" ? { body: JSON.stringify({ userId: "foreign", role: "ADMIN", doctorId: randomUUID(), localReady: true }) } : {}),
    });
    assert.equal(handlerCalls - before, response.status === 200 ? 1 : 0);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response.status;
  };
  try {
    assert.equal(await request("/preparations", { authorization: "" }), 401);
    assert.equal(await request("/patients/search", { authorization: "" }), 401);
    assert.equal(await request("/preparation-queue-session", { authorization: "" }), 401);
    factor.confirmedAt = null;
    assert.equal(await request("/preparations"), 403);
    assert.equal(await request("/patients/search"), 403);
    assert.equal(await request("/preparation-queue-session"), 403);
    assert.equal(await request("/actions"), 403);
    factor.confirmedAt = new Date();
    session.revokedAt = new Date();
    assert.equal(await request("/preparations"), 403);
    session.revokedAt = null;
    live = false;
    assert.equal(await request("/preparations"), 401);
    live = true;
    role.permissions = [];
    assert.equal(await request("/preparations"), 403);
    role.permissions = [{ permission: { code: "DOCTOR_MODULE_ACCESS" } }];
    for (const code of ["PATIENT", "ADMIN"]) { role.code = code; assert.equal(await request("/preparations"), 403); }
    role.code = "DOCTOR_SECRETARY";
    assert.equal(await request("/preparations"), 200);
    assert.equal(await request("/patients/search"), 200);
    assert.equal(await request("/preparation-queue-session"), 200);
    assert.equal(await request("/actions"), 200);
    freshFirstFactor = false;
    assert.equal(await request(`/vaults/${vaultId}/abandon`), 200);
    assert.equal(await request(`/vaults/${vaultId}/recover`), 403);
    assert.equal(await request(`/vaults/${vaultId}/recovery-challenges`), 403);
    freshFirstFactor = true;
    session.stepUpAt = new Date(Date.now() - 600_001);
    assert.equal(await request(`/vaults/${vaultId}/recover`), 403);
    session.stepUpAt = new Date();
    assert.equal(await request(`/vaults/${vaultId}/recover`), 200);
    assert.equal(await request(`/vaults/${vaultId}/recovery-challenges`), 200);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

test("Clerk authenticator sessions prepare offline work only while live, with fresh recovery proof", async () => {
  const userId = randomUUID();
  const role = { code: "DOCTOR_SECRETARY", isActive: true, permissions: [{ permission: { code: "DOCTOR_MODULE_ACCESS" } }] };
  const user = { id: userId, firebaseUid: "clerk:user_clerk_offline", status: "ACTIVE", role,
    doctorSecretary: { id: randomUUID(), isActive: true, assignedDoctorId: randomUUID() } };
  let secondFactorVerified = true;
  let recentlyReverified = true;
  let live = true;
  let liveChecks = 0;
  let handlerCalls = 0;
  const database = { $transaction: async (run) => run(database), $queryRaw: async () => [], $queryRawUnsafe: async () => [],
    user: { findUnique: async () => user },
    // This clinic uses Clerk's authenticator; it has no app-managed MFA rows.
    userMfaFactor: { findUnique: async () => null }, userMfaSession: { findUnique: async () => null },
    doctorSecretary: { findUnique: async () => user.doctorSecretary },
    doctor: { findUnique: async () => ({ user: { status: "ACTIVE", role: { code: "DOCTOR", isActive: true } } }) } };
  const getClerkAuth = (req) => req.auth();
  const options = { database, getClerkAuth, legacyEnabled: () => false, applicationMfaEnabled: () => false };
  const authenticate = createAuthenticate({ ...options, clerkConfigured: true });
  const reverify = createRequireReverification(options);
  const protectedHandler = (_req, res) => { handlerCalls++; res.json({ ok: true }); };
  const controllers = { preparationAvailable: () => true };
  for (const name of ["publicKeys", "preparationOptions", "patientCandidates", "ensurePreparationQueueSession", "deviceChallenge", "enrollDevice", "deviceStatus", "drainAccess", "escrow", "abandonVault", "prepare", "activate", "recoveryChallenge", "recover"]) controllers[name] = protectedHandler;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.auth = () => ({ isAuthenticated: true, userId: "user_clerk_offline", sessionId: "sess_clerk_offline_test",
      factorVerificationAge: secondFactorVerified ? [0, 0] : [0, -1],
      has: ({ reverification }) => reverification === "strict_mfa" && recentlyReverified });
    next();
  });
  app.use("/api/offline", createOfflineRouter({ authenticate, reverify, controllers, database,
    verifyClerkSession: async () => { liveChecks++; if (!live) throw new AppError("Session revoked.", 401); } }));
  app.use(errorHandler);
  const server = await new Promise((resolve) => { const listener = app.listen(0, "127.0.0.1", () => resolve(listener)); });
  const vaultId = randomUUID();
  const request = async (path) => {
    const before = handlerCalls;
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/offline${path}`, {
      method: "POST", headers: { authorization: "Bearer simulated-clerk-session", "content-type": "application/json" },
      body: JSON.stringify({ mfaVerified: true, reverified: true }),
    });
    assert.equal(handlerCalls - before, response.status === 200 ? 1 : 0);
    return response.status;
  };
  try {
    secondFactorVerified = false;
    assert.equal(await request("/preparations"), 403, "browser claims cannot replace current Clerk MFA");
    secondFactorVerified = true;
    live = false;
    assert.equal(await request("/preparations"), 401, "revoked live Clerk session cannot issue offline authority");
    live = true;
    assert.equal(await request("/preparations"), 200, "verified Clerk MFA permits a prepared session without app MFA rows");
    recentlyReverified = false;
    assert.equal(await request(`/vaults/${vaultId}/abandon`), 200);
    assert.equal(await request(`/vaults/${vaultId}/recover`), 403, "recovery requires recent strict MFA");
    recentlyReverified = true;
    assert.equal(await request(`/vaults/${vaultId}/recover`), 200);
    assert.ok(liveChecks >= 4, "offline requests verify live Clerk session status");
  } finally { await new Promise((resolve) => server.close(resolve)); }
});
