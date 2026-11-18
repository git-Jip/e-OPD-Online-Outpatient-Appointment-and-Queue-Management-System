import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
const { prisma } = await import("../../src/config/prisma.js");
const { retainedArtifactStorage } = await import("../../src/services/retainedArtifactStorage.js");
const { downloadReport } = await import("../../src/controllers/staffOperationsController.js");
const { downloadBackup } = await import("../../src/controllers/adminController.js");
const { getReportDownload, deleteReport } = await import("../../src/services/staffOperationsService.js");
const { getBackupDownload } = await import("../../src/services/backupService.js");
const id = "11111111-1111-4111-8111-111111111111";
const owner = "22222222-2222-4222-8222-222222222222";
const namespace = "migration-33333333-3333-4333-8333-333333333333";
const record = (kind, fileName) => ({ id, fileName, generatedById: owner, status: kind === "reports" ? "READY" : "COMPLETED", format: "XLSX",
  storagePath: `supabase://e-opd-medical-requests/${kind}/${namespace}/${fileName}` });
function replace(t, target, key, implementation) {
  const original = target[key];
  target[key] = t.mock.fn(implementation);
  t.after(() => { target[key] = original; });
  return target[key];
}

function response() {
  const res = new PassThrough(), chunks = [];
  res.on("data", bytes => chunks.push(bytes));
  res.attachment = value => { res.fileName = value; };
  res.type = value => { res.contentType = value; };
  return { res, bytes: () => Buffer.concat(chunks) };
}

test("hosted report download keeps the owner filter and Excel response headers", async t => {
  replace(t, prisma.oPDStaff, "findUnique", async () => ({ isActive: true }));
  replace(t, prisma.auditTrail, "create", async () => ({}));
  const report = record("reports", "saved.xlsx");
  const lookup = replace(t, prisma.report, "findFirst", async () => report);
  const read = t.mock.method(retainedArtifactStorage, "read", async () => Buffer.from("PK-private-report"));
  const output = response();
  await downloadReport({ auth: { userId: owner }, params: { id }, get: () => null }, output.res);
  assert.equal(output.res.fileName, report.fileName);
  assert.equal(output.res.contentType, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.equal(output.bytes().toString(), "PK-private-report");
  assert.deepEqual(lookup.mock.calls[0].arguments[0].where, { id, generatedById: owner, status: "READY" });
  assert.equal(read.mock.calls[0].arguments[0], "reports");
});

test("foreign or missing reports never read storage", async t => {
  replace(t, prisma.oPDStaff, "findUnique", async () => ({ isActive: true }));
  replace(t, prisma.report, "findFirst", async () => null);
  const read = t.mock.method(retainedArtifactStorage, "read", async () => assert.fail("foreign report reached storage"));
  await assert.rejects(getReportDownload(owner, id), { statusCode: 404 });
  assert.equal(read.mock.calls.length, 0);
});

test("hosted encrypted backup download returns the original attachment bytes", async t => {
  const backup = record("backups", "saved.dump.enc");
  replace(t, prisma.backupRecord, "findUnique", async () => backup);
  replace(t, prisma.auditTrail, "create", async () => ({}));
  const read = t.mock.method(retainedArtifactStorage, "read", async () => Buffer.from("EOPDBAK1-private-backup"));
  const output = response();
  await downloadBackup({ params: { id }, auth: { userId: owner }, get: () => null }, output.res);
  assert.equal(output.res.fileName, backup.fileName);
  assert.equal(output.res.contentType, "application/octet-stream");
  assert.equal(output.bytes().toString(), "EOPDBAK1-private-backup");
  assert.equal(read.mock.calls[0].arguments[0], "backups");
});

test("unfinished backups cannot reach cloud storage", async t => {
  replace(t, prisma.backupRecord, "findUnique", async () => ({ ...record("backups", "pending.dump.enc"), status: "PENDING" }));
  const read = t.mock.method(retainedArtifactStorage, "read", async () => assert.fail("pending backup reached storage"));
  await assert.rejects(getBackupDownload(id), { statusCode: 404 });
  assert.equal(read.mock.calls.length, 0);
});

test("failed cloud report removal rolls back its row and audit", async t => {
  const report = record("reports", "saved.xlsx");
  replace(t, prisma.oPDStaff, "findUnique", async () => ({ isActive: true }));
  let deleted = false, committed = false;
  t.mock.method(retainedArtifactStorage, "remove", async () => { throw new Error("fixture unavailable"); });
  replace(t, prisma, "$transaction", async callback => {
    const transaction = { $queryRaw: async () => [], report: {
      findFirst: async () => report, count: async () => 0, delete: async () => { deleted = true; },
    }, auditTrail: { create: async () => ({}) } };
    try { const result = await callback(transaction); committed = true; return result; }
    catch (error) { deleted = false; throw error; }
  });
  await assert.rejects(deleteReport(owner, id), { statusCode: 503 });
  assert.equal(deleted, false);
  assert.equal(committed, false);
});
