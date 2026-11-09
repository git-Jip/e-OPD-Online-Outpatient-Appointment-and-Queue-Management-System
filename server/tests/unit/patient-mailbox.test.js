import assert from "node:assert/strict";
import test from "node:test";
import { deletePatientMailboxSchema } from "../../src/common/validators/patientSchemas.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:1/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
const { deletePatientMailboxDocuments, filterPatientMailboxDocuments, patientMailboxArchiveType } =
  await import("../../src/services/patientMailboxService.js");

const context = { actorUserId: "account", ipAddress: "127.0.0.1", userAgent: "test" };
const document = (id, extra = {}) => ({
  id, patientId: "own", status: "RELEASED", deliveryMethod: "ONLINE",
  documentFileName: `${id}.pdf`, documentStoragePath: `documents/${id}.pdf`,
  documentUploadedAt: new Date("2026-11-01T00:00:00Z"),
  releasedAt: new Date("2026-11-02T00:00:00Z"), certificateRevision: 1,
  ...extra,
});

function fixture(requests, { auditFailure = false } = {}) {
  let state = { archives: [], audits: [] };
  const calls = [];
  const db = {
    $queryRaw: async () => { calls.push("lock"); return [{ id: context.actorUserId }]; },
    patient: { findUnique: async () => ({ id: "own" }) },
    patientRecordAccess: { findMany: async () => [{ patientId: "verified-link" }] },
    medicalRequest: { findMany: async ({ where }) => requests.filter(row =>
      where.id.in.includes(row.id) && where.patientId.in.includes(row.patientId)) },
    archive: {
      findMany: async ({ where }) => state.archives.filter(row =>
        row.entityType === where.entityType && row.archivedById === where.archivedById &&
        where.entityId.in.includes(row.entityId) && (where.restoredAt === undefined || row.restoredAt === null)),
      createMany: async ({ data }) => { calls.push("archive"); state.archives.push(...data); },
      update: async ({ where, data }) => {
        calls.push("update");
        const row = state.archives.find(row => row.entityId === where.entityType_entityId.entityId);
        Object.assign(row, data);
      },
    },
    auditTrail: { createMany: async ({ data }) => {
      if (auditFailure) throw new Error("Audit unavailable");
      state.audits.push(...data);
    } },
    $transaction: async (work, options) => {
      assert.equal(options.isolationLevel, "Serializable");
      const before = structuredClone(state);
      try { return await work(db); } catch (error) { state = before; throw error; }
    },
  };
  return { db, calls, get state() { return state; } };
}

test("mailbox input accepts only a bounded array of UUIDs", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  assert.deepEqual(deletePatientMailboxSchema.parse({ requestIds: [id] }), { requestIds: [id] });
  for (const value of [{}, { requestIds: [] }, { requestIds: ["bad"] },
    { requestIds: Array(101).fill(id) }, { requestIds: [id], patientId: "other" }]) {
    assert.equal(deletePatientMailboxSchema.safeParse(value).success, false);
  }
});

test("deleting own and verified-linked documents preserves requests and audits the private removals", async () => {
  const requests = [document("one"), document("two", { patientId: "verified-link" })];
  const original = structuredClone(requests);
  const data = fixture(requests);
  const result = await deletePatientMailboxDocuments(context, ["one", "two", "one"], data.db);
  assert.deepEqual(result, { deletedCount: 2, deletedIds: ["one", "two"] });
  assert.equal(data.calls[0], "lock");
  assert.deepEqual(requests, original, "request status, file and payment records are untouched");
  assert.equal(data.state.archives.length, 2);
  assert.ok(data.state.archives.every(row => row.entityType === patientMailboxArchiveType && row.archivedById === "account"));
  assert.deepEqual(data.state.audits.map(row => [row.actorUserId, row.action, row.entityId]), [
    ["account", "PATIENT_MAILBOX_DOCUMENT_DELETED", "one"], ["account", "PATIENT_MAILBOX_DOCUMENT_DELETED", "two"],
  ]);
  assert.deepEqual(await filterPatientMailboxDocuments("account", requests, data.db), []);
  assert.deepEqual(await filterPatientMailboxDocuments("another-account", requests, data.db), requests);
});

test("a mixed selection containing another patient's document fails atomically", async () => {
  const data = fixture([document("one"), document("private", { patientId: "unlinked" })]);
  await assert.rejects(deletePatientMailboxDocuments(context, ["one", "private"], data.db), { statusCode: 404 });
  assert.equal(data.state.archives.length, 0);
  assert.equal(data.state.audits.length, 0);
});

test("unreleased, pickup and missing-file requests cannot be removed as mailbox documents", async () => {
  for (const extra of [{ status: "PENDING" }, { status: "READY_FOR_RELEASE" },
    { deliveryMethod: "HOSPITAL_PICKUP" }, { documentStoragePath: null }, { documentFileName: null }]) {
    const data = fixture([document("one"), document("invalid", extra)]);
    await assert.rejects(deletePatientMailboxDocuments(context, ["one", "invalid"], data.db), { statusCode: 409 });
    assert.equal(data.state.archives.length, 0);
  }
});

test("repeated removal is idempotent; a replaced document is visible until separately removed", async () => {
  const request = document("one");
  const data = fixture([request]);
  await deletePatientMailboxDocuments(context, [request.id], data.db);
  assert.equal((await deletePatientMailboxDocuments(context, [request.id], data.db)).deletedCount, 0);
  assert.equal(data.state.audits.length, 1);
  request.certificateRevision += 1;
  request.documentStoragePath = "documents/replaced.pdf";
  assert.deepEqual(await filterPatientMailboxDocuments("account", [request], data.db), [request]);
  await deletePatientMailboxDocuments(context, [request.id], data.db);
  assert.equal(data.state.archives.length, 1);
  assert.equal(data.state.audits.length, 2);
  assert.deepEqual(await filterPatientMailboxDocuments("account", [request], data.db), []);
});

test("pending requests remain in tracking and restored markers do not hide documents", async () => {
  const request = document("one");
  const pending = document("pending", { status: "PENDING" });
  const data = fixture([request, pending]);
  await deletePatientMailboxDocuments(context, [request.id], data.db);
  assert.deepEqual(await filterPatientMailboxDocuments("account", [request, pending], data.db), [pending]);
  data.state.archives[0].restoredAt = new Date();
  assert.deepEqual(await filterPatientMailboxDocuments("account", [request], data.db), [request]);
  await deletePatientMailboxDocuments(context, [request.id], data.db);
  assert.equal(data.state.archives[0].restoredAt, null);
});

test("an audit failure rolls back all mailbox removals", async () => {
  const data = fixture([document("one")], { auditFailure: true });
  await assert.rejects(deletePatientMailboxDocuments(context, ["one"], data.db), /Audit unavailable/u);
  assert.equal(data.state.archives.length, 0);
});
