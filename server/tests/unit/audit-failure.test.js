import assert from "node:assert/strict";
import test from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:1/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
const { auditRequestFailure } = await import("../../src/services/auditFailureService.js");

test("denied audit review is attributable without recording request bodies or query strings", async () => {
  const rows = [];
  const req = { originalUrl: "/api/admin/audit-trail?action=private-search", method: "GET",
    auth: { userId: "actor-id", role: "PATIENT" }, auditRequestId: "request-id",
    route: { path: "/audit-trail" }, ip: "127.0.0.1", get: () => "browser",
    body: { password: "private-password" } };
  const record = async data => { rows.push(data); };
  await auditRequestFailure({ statusCode: 403, details: { code: "ACCESS_DENIED" } }, req, record);
  await auditRequestFailure({ statusCode: 403 }, req, record);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].action, "AUTH_ACCESS_DENIED");
  assert.equal(rows[0].outcome, "DENIED");
  assert.equal(rows[0].entityType, "AUDIT_TRAIL");
  assert.equal(rows[0].actorUserId, "actor-id");
  assert.equal(rows[0].requestId, "request-id");
  assert.equal(JSON.stringify(rows).includes("private-"), false);
});

test("sensitive download failures are recorded but ordinary reads and public certificate verification stay quiet", async () => {
  const rows = [];
  const record = async data => { rows.push(data); };
  const req = { originalUrl: "/api/patient/medical-requests/11111111-1111-4111-8111-111111111111/document", method: "GET",
    auth: { userId: "actor-id", role: "PATIENT" }, get: () => "browser" };
  await auditRequestFailure({ statusCode: 404 }, req, record);
  assert.equal(rows[0].outcome, "FAILED");
  assert.equal(rows[0].entityId, "11111111-1111-4111-8111-111111111111");
  await auditRequestFailure({ statusCode: 500 }, { ...req, auditFailureRecorded: false, originalUrl: "/api/patient/appointments" }, record);
  await auditRequestFailure({ statusCode: 403 }, { ...req, auditFailureRecorded: false, originalUrl: "/api/certificates/verify/private-token" }, record);
  assert.equal(rows.length, 1);
});

test("audit unavailability preserves denial and logs only operational metadata", async () => {
  const messages = [];
  const originalError = console.error;
  console.error = (...parts) => messages.push(parts);
  const req = { originalUrl: "/api/admin/audit-trail?search=private-patient", method: "GET",
    auth: { userId: "actor-id", role: "PATIENT" }, auditRequestId: "request-id", get: () => "browser" };
  try {
    await auditRequestFailure({ statusCode: 403, message: "private-error" }, req,
      async () => { throw new Error("private-database-connection"); });
  } finally {
    console.error = originalError;
  }
  assert.equal(req.auditFailureRecorded, undefined);
  assert.deepEqual(messages, [["Unable to record audit failure", { requestId: "request-id", status: 403, module: "AUDIT_TRAIL" }]]);
});
