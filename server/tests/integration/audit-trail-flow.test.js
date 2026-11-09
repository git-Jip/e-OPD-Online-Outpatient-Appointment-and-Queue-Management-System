import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { hash } from "bcryptjs";
import pg from "pg";
import { app } from "../../src/app.js";
import { prisma } from "../../src/config/prisma.js";
import { auditContext } from "../../src/config/auditContext.js";
import { ensureSystemRoles } from "../../src/services/roleService.js";
import { auditAuthenticatedSession, auditRecordChange, auditSensitiveAccess, writeAuditTrail } from "../../src/services/auditService.js";
import { readAuditTrailPage } from "../../src/services/auditTrailReadService.js";

// This proof includes migration replay and grant changes. It must run through
// the disposable runner, never against an application or hosted database.
const databaseUrl = new URL(process.env.DATABASE_URL);
assert.ok(["localhost", "127.0.0.1"].includes(databaseUrl.hostname));
assert.match(databaseUrl.pathname, /^\/eopd_fixture_[a-f0-9]{16}_test$/u);
const sql = new pg.Client({ connectionString: databaseUrl.toString() });
let server;
let baseUrl;
const password = "AuditFixture123!";
const omitted = "[Sensitive content omitted]";

async function request(path, { token, ...options } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", "User-Agent": "Audit integration fixture",
      ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers },
  });
  return { status: response.status, requestId: response.headers.get("x-request-id"), body: await response.json() };
}

async function getAudit(query, token) {
  const response = await request(`/admin/audit-trail?${new URLSearchParams(query)}`, { token });
  assert.equal(response.status, 200, response.body.message);
  return response.body;
}

async function replayMigrationWithHistoricalRow() {
  const migration = await readFile(new URL("../../prisma/migrations/20261109010000_audit_trail_coverage/migration.sql", import.meta.url), "utf8");
  await sql.query("BEGIN");
  try {
    await sql.query('CREATE SCHEMA audit_migration_fixture');
    await sql.query('SET LOCAL search_path TO audit_migration_fixture, pg_catalog');
    await sql.query('CREATE TABLE "AuditLog" ("id" UUID PRIMARY KEY, "createdAt" TIMESTAMP NOT NULL)');
    const historicalId = randomUUID();
    await sql.query('INSERT INTO "AuditLog" ("id", "createdAt") VALUES ($1, NOW())', [historicalId]);
    await sql.query(migration.replace(/^BEGIN;\s*/u, "").replace(/COMMIT;\s*$/u, ""));
    const historical = (await sql.query('SELECT "outcome", "actorRole", "actorLabel" FROM "AuditLog" WHERE "id" = $1', [historicalId])).rows[0];
    assert.deepEqual(historical, { outcome: "UNKNOWN", actorRole: null, actorLabel: null });
    const fresh = (await sql.query('INSERT INTO "AuditLog" ("id", "createdAt") VALUES ($1, NOW()) RETURNING "outcome"', [randomUUID()])).rows[0];
    assert.equal(fresh.outcome, "SUCCESS");
    assert.equal((await sql.query("SELECT relrowsecurity FROM pg_class WHERE oid = 'audit_migration_fixture.\"AuditLog\"'::regclass")).rows[0].relrowsecurity, true);
  } finally {
    await sql.query("ROLLBACK");
  }
}

try {
  await sql.connect();
  await replayMigrationWithHistoricalRow();
  const systemRow = await prisma.auditTrail.create({ data: { action: "QUEUE_SESSION_AUTO_CLOSED", entityType: "QUEUE_SESSION" } });
  const storedSystem = (await sql.query('SELECT "actorRole", "actorLabel", "actorUserId", "outcome" FROM "AuditLog" WHERE "id" = $1', [systemRow.id])).rows[0];
  assert.deepEqual(storedSystem, { actorRole: null, actorLabel: null, actorUserId: null, outcome: "SUCCESS" });
  await ensureSystemRoles();
  const roles = await prisma.role.findMany();
  const roleId = code => roles.find(role => role.code === code).id;
  const passwordHash = await hash(password, 4);
  const admin = await prisma.user.create({ data: {
    email: "audit-admin@eopd.test", passwordHash, roleId: roleId("ADMIN"),
    termsAcceptedAt: new Date(), termsVersion: "1.0",
    administrator: { create: { firstName: "Audit", middleName: "Review", lastName: "Administrator",
      employeeNumber: "AUDIT-FIXTURE", contactNumber: "09171234567", position: "Administrator" } },
  } });
  const patient = await prisma.user.create({ data: {
    email: "audit-patient@eopd.test", passwordHash, roleId: roleId("PATIENT"),
    termsAcceptedAt: new Date(), termsVersion: "1.0",
    patient: { create: { firstName: "Audit", lastName: "Patient", contactNumber: "09171234568",
      dateOfBirth: new Date("1990-01-01"), addressLine: "Fixture address", city: "Balayan", province: "Batangas" } },
  } });
  server = app.listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const signIn = async email => {
    const response = await request("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
    assert.equal(response.status, 200, response.body.message);
    const logged = await prisma.auditTrail.findFirstOrThrow({ where: { actorUserId: response.body.user.id, action: "AUTH_SIGN_IN_SUCCEEDED", requestId: response.requestId } });
    assert.equal(logged.actorRole, response.body.user.role);
    assert.equal(logged.outcome, "SUCCESS");
    assert.equal(logged.userAgent, "Audit integration fixture");
    return response.body.accessToken;
  };
  const adminToken = await signIn(admin.email);
  const patientToken = await signIn(patient.email);
  const blocked = await request("/admin/audit-trail", { token: patientToken });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.auditTrails, undefined);
  const denied = await request("/admin/users", { token: patientToken });
  assert.equal(denied.status, 403);
  const deniedLog = await prisma.auditTrail.findFirstOrThrow({ where: { requestId: denied.requestId } });
  assert.equal(deniedLog.actorUserId, patient.id);
  assert.equal(deniedLog.actorRole, "PATIENT");
  assert.equal(deniedLog.outcome, "DENIED");
  const failed = await request(`/admin/users/${patient.id}/status`, { token: adminToken, method: "PATCH", body: JSON.stringify({ status: "INVALID", password: "must-not-be-logged" }) });
  assert.equal(failed.status, 400);
  const failedLog = await prisma.auditTrail.findFirstOrThrow({ where: { requestId: failed.requestId } });
  assert.equal(failedLog.outcome, "FAILED");
  assert.ok(!JSON.stringify(failedLog).includes("must-not-be-logged"));

  const req = { auth: { userId: admin.id, role: "ADMIN", authSessionId: "fixture-session" },
    auditRequestId: randomUUID(), ip: "127.0.0.1", get: () => "Audit integration fixture" };
  await auditContext.run({ req, requestId: req.auditRequestId, actors: new Map() }, async () => {
    await Promise.all(Array.from({ length: 5 }, () => auditAuthenticatedSession(req,
      { id: admin.id, role: "ADMIN", displayName: "Audit Review Administrator" }, "same-restored-session")));
    await Promise.all(Array.from({ length: 5 }, () => auditSensitiveAccess(req, "PATIENT", [patient.id, patient.id])));
    const row = await writeAuditTrail({ actorUserId: admin.id, action: "PATIENT_PROFILE_UPDATED", entityType: "PATIENT", entityId: patient.id,
      oldValues: { status: "OLD", diagnosis: "sensitive-old-diagnosis" },
      newValues: { status: "NEW", diagnosis: "sensitive-diagnosis", email: "private@example.test", password: "usable-password", nested: { accessToken: "usable-token" } } });
    assert.equal(row.actorLabel, "Audit Review Administrator");
    assert.equal(row.requestId, req.auditRequestId);
    assert.ok(row.changedFields.includes("diagnosis"));
    const raw = (await sql.query('SELECT "oldValues", "newValues" FROM "AuditLog" WHERE "id" = $1', [row.id])).rows[0];
    assert.equal(raw.oldValues.diagnosis, omitted);
    assert.equal(raw.newValues.diagnosis, omitted);
    assert.equal(raw.newValues.email, omitted);
    assert.equal(raw.newValues.password, omitted);
    assert.equal(raw.newValues.nested.accessToken, omitted);
    assert.equal(raw.newValues.status, "NEW");
    const api = await getAudit({ action: "PATIENT_PROFILE_UPDATED", exact: "true" }, adminToken);
    assert.deepEqual(api.auditTrails.find(item => item.id === row.id).newValues, raw.newValues);
  });
  assert.equal(await prisma.auditTrail.count({ where: { action: "AUTH_SIGN_IN_SUCCEEDED", requestId: req.auditRequestId } }), 1);
  assert.equal(await prisma.auditTrail.count({ where: { action: "PATIENT_VIEWED", actorUserId: admin.id, entityId: patient.id } }), 1);

  // Actor snapshots must use this transaction's view, including accounts that
  // have not committed yet, rather than borrowing another pool connection.
  await prisma.$transaction(async transaction => {
    const transactionActor = await transaction.user.create({ data: {
      email: "audit-transaction-actor@eopd.test", passwordHash, roleId: roleId("ADMIN"),
      termsAcceptedAt: new Date(), termsVersion: "1.0",
      administrator: { create: { firstName: "Transaction", middleName: "Audit", lastName: "Actor",
        employeeNumber: "AUDIT-TX-ACTOR", contactNumber: "09171234569", position: "Administrator" } },
    } });
    const row = await writeAuditTrail({ database: transaction, actorUserId: transactionActor.id,
      action: "USER_CREATED", entityType: "USER", entityId: transactionActor.id });
    assert.equal(row.actorRole, "ADMIN");
    assert.equal(row.actorLabel, "Transaction Audit Actor");
  });

  const rollbackId = randomUUID();
  await assert.rejects(prisma.$transaction(async transaction => {
    await transaction.user.update({ where: { id: patient.id }, data: { status: "INACTIVE" } });
    await auditRecordChange({ database: transaction, actorUserId: admin.id, action: "USER_STATUS_CHANGED", entityType: "USER", entityId: rollbackId,
      before: { status: "ACTIVE" }, after: { status: "INACTIVE" }, fields: ["status"] });
    throw new Error("rollback-fixture");
  }), /rollback-fixture/u);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: patient.id } })).status, "ACTIVE");
  assert.equal(await prisma.auditTrail.count({ where: { entityId: rollbackId } }), 0);
  // An audit persistence failure must abort the associated business change.
  await assert.rejects(prisma.$transaction(async transaction => {
    await transaction.user.update({ where: { id: patient.id }, data: { status: "INACTIVE" } });
    await writeAuditTrail({ database: transaction, actorUserId: admin.id,
      action: "A".repeat(101), entityType: "USER", entityId: patient.id });
  }));
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: patient.id } })).status, "ACTIVE");

  for (const [action, category, excludedCategory] of [
    ["PATIENT_CASH_ONSITE_SELECTED", "PAYMENTS", "PATIENTS"],
    ["PATIENT_ONLINE_PAYMENT_SELECTED", "PAYMENTS", "PATIENTS"],
    ["PATIENT_CLINIC_QUEUE_JOINED", "VISITS", "PATIENTS"],
    ["PATIENT_MAILBOX_DOCUMENT_DELETED", "DOCUMENTS", "PATIENTS"],
    ["PRIORITY_DOCUMENT_DOWNLOAD_STARTED", "DOCUMENTS", "VISITS"],
    ["BULK_PATIENT_ARCHIVE_FAILED", "PATIENTS", "VISITS"],
  ]) {
    const row = await writeAuditTrail({ actorUserId: admin.id, action, entityType: "CATEGORY_FIXTURE" });
    const matching = await getAudit({ action, exact: "true", category }, adminToken);
    assert.ok(matching.auditTrails.some(item => item.id === row.id), `${action} must appear in ${category}`);
    const excluded = await getAudit({ action, exact: "true", category: excludedCategory }, adminToken);
    assert.equal(excluded.auditTrails.length, 0, `${action} must not appear in ${excludedCategory}`);
  }

  // Millisecond ties need the second ordering key to avoid skipped/duplicate rows.
  const tiedAt = new Date("2026-11-08T16:00:00.000Z");
  const ids = Array.from({ length: 5 }, () => randomUUID()).sort().reverse();
  for (const id of ids) await prisma.auditTrail.create({ data: { id, actorUserId: admin.id,
    action: "PAYMENT_AUDIT_FIXTURE", entityType: "PAYMENT", outcome: "SUCCESS", createdAt: tiedAt } });
  await prisma.auditTrail.create({ data: { actorUserId: patient.id, action: "PAYMENT_AUDIT_FIXTURE", entityType: "PAYMENT", outcome: "DENIED", createdAt: new Date("2026-11-09T15:59:59.999Z") } });
  await prisma.auditTrail.create({ data: { actorUserId: admin.id, action: "PAYMENT_AUDIT_FIXTURE_EXTRA", entityType: "PAYMENT", outcome: "SUCCESS", createdAt: tiedAt } });
  await prisma.auditTrail.create({ data: { actorUserId: admin.id, action: "PAYMENT_AUDIT_FIXTURE", entityType: "PAYMENT", outcome: "SUCCESS", createdAt: new Date("2026-11-09T16:00:00.000Z") } });
  const filters = { action: "PAYMENT_AUDIT_FIXTURE", entityType: "PAYMENT", exact: "true", category: "PAYMENTS", actorRole: "ADMIN", outcome: "SUCCESS", dateFrom: "2026-11-09", dateTo: "2026-11-09", limit: "2" };
  const found = [];
  let cursor;
  do {
    const page = await getAudit({ ...filters, ...(cursor ? { cursor } : {}) }, adminToken);
    found.push(...page.auditTrails.map(row => row.id));
    cursor = page.nextCursor;
  } while (cursor);
  assert.deepEqual(found, ids);
  assert.equal((await getAudit({ ...filters, actorRole: "PATIENT", outcome: "DENIED" }, adminToken)).auditTrails.length, 1);
  assert.equal((await getAudit({ ...filters, category: "VISITS" }, adminToken)).auditTrails.length, 0);
  assert.equal((await request("/admin/audit-trail?dateFrom=2026-11-10&dateTo=2026-11-09", { token: adminToken })).status, 400);
  assert.equal((await request(`/admin/audit-trail?cursor=${randomUUID()}`, { token: adminToken })).status, 400);
  const permission = await prisma.permission.findUniqueOrThrow({ where: { code: "VIEW_AUDIT_TRAIL" } });
  await prisma.rolePermission.delete({ where: { roleId_permissionId: { roleId: roleId("ADMIN"), permissionId: permission.id } } });
  assert.equal((await request("/admin/audit-trail", { token: adminToken })).status, 403);

  // A legacy JSON payload written before privacy filtering must also be safe at read time.
  const legacyId = randomUUID();
  await sql.query('INSERT INTO "AuditLog" ("id", "action", "entityType", "outcome", "newValues", "createdAt") VALUES ($1, $2, $3, $4, $5, NOW())',
    [legacyId, "LEGACY_AUDIT_FIXTURE", "PATIENT", "UNKNOWN", JSON.stringify({ diagnosis: "legacy-private-diagnosis", password: "legacy-password", status: "ACTIVE" })]);
  const legacy = (await readAuditTrailPage({ action: "LEGACY_AUDIT_FIXTURE", exact: "true" })).auditTrails[0];
  assert.equal(legacy.outcome, "UNKNOWN");
  assert.equal(legacy.newValues.diagnosis, omitted);
  assert.equal(legacy.newValues.password, omitted);
  assert.equal(legacy.newValues.status, "ACTIVE");
  console.log("Audit trail integration passed: migration history, actor/request metadata, storage/API privacy, outcomes, permission gates, idempotency, rollback, filters and tied cursor pages.");
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await sql.end();
  await prisma.$disconnect();
}
