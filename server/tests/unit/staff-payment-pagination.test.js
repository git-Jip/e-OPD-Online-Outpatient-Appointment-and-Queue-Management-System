import assert from "node:assert/strict";
import test from "node:test";
import { paymentQuerySchema } from "../../src/common/validators/operationsSchemas.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
const { prisma } = await import("../../src/config/prisma.js");
const { getPayments } = await import("../../src/controllers/staffOperationsController.js");
const { listPayments } = await import("../../src/services/staffOperationsService.js");
const doctorId = "11111111-1111-4111-8111-111111111111";

function replace(t, object, key, implementation) {
  const original = object[key];
  const replacement = t.mock.fn(implementation);
  object[key] = replacement; t.after(() => { object[key] = original; });
  return replacement;
}
function fixture(t, { history = 24, worklist = 13, active = true } = {}) {
  replace(t, prisma.oPDStaff, "findUnique", async () => active ? { isActive: true } : null);
  const count = t.mock.fn(async ({ where }) => where.status === "VERIFIED" ? history : worklist);
  const findMany = t.mock.fn(async () => [{ id: "payment-one", subtotal: 200, amountDue: 200, amountPaid: 200, totalDiscount: 0, status: "VERIFIED" }]);
  const transaction = replace(t, prisma, "$transaction", async callback => callback({
    paymentRecord: { count, findMany },
    doctor: { findMany: async () => [{ id: doctorId, firstName: "Mira", lastName: "Example" }] },
  }));
  return { count, findMany, transaction };
}

test("payment pagination accepts bounded page sizes and rejects invalid paging before lookup", async () => {
  assert.equal(paymentQuerySchema.parse({ page: "2", pageSize: "10", view: "WORKLIST" }).page, 2);
  for (const query of [{ page: "0" }, { page: "1.5" }, { pageSize: "51" }, { pageSize: "0" }, { view: "ANY" }, { channel: "CARD" }, { channel: "" }, { channel: ["CASH", "ONLINE"] }]) {
    await assert.rejects(getPayments({ query, auth: { userId: "staff" } }, { json: () => assert.fail("invalid query must not succeed") }));
  }
});

test("staff history filters before pagination, returns full counts and keeps the legacy response compatible", async t => {
  const { count, findMany, transaction } = fixture(t);
  let result;
  await getPayments({ auth: { userId: "staff" }, query: { page: "2", pageSize: "10", view: "HISTORY", doctorId, type: "MEDICAL_REQUEST" } }, { json: value => { result = value; } });
  assert.deepEqual(result.pageInfo, { page: 2, pageSize: 10, pageCount: 3, total: 24 });
  assert.deepEqual(result.counts, { history: 24, worklist: 13 });
  assert.equal(result.payments[0].amountDue, 200);
  assert.deepEqual(result.doctors, [{ id: doctorId, name: "Mira Example" }]);
  const query = findMany.mock.calls[0].arguments[0];
  assert.equal(query.skip, 10); assert.equal(query.take, 10);
  assert.equal(query.where.status, "VERIFIED"); assert.deepEqual(query.where.medicalRequestId, { not: null });
  assert.deepEqual(query.where.OR, [
    { appointment: { doctorId } },
    { medicalRequest: { OR: [{ doctorId }, { doctorId: null, appointment: { doctorId } }] } },
  ]);
  assert.deepEqual(query.orderBy, [{ createdAt: "desc" }, { id: "desc" }]);
  assert.deepEqual(count.mock.calls.map(call => call.arguments[0].where.status), ["VERIFIED", "PENDING_VERIFICATION"]);
  assert.equal(transaction.mock.calls[0].arguments[1].isolationLevel, "RepeatableRead");
  const legacy = replace(t, prisma.paymentRecord, "findMany", async () => []);
  await getPayments({ auth: { userId: "staff" }, query: { type: "ALL" } }, { json: value => { result = value; } });
  assert.deepEqual(result, { payments: [] }); assert.equal(legacy.mock.calls[0].arguments[0].take, 300);
});

test("awaiting-review pages use only pending payments and combine consultation and doctor filters", async t => {
  const { findMany } = fixture(t);
  const result = await listPayments("staff", { page: 2, pageSize: 10, view: "WORKLIST", doctorId, type: "APPOINTMENT" });
  assert.deepEqual(result.pageInfo, { page: 2, pageSize: 10, pageCount: 2, total: 13 });
  assert.equal(findMany.mock.calls[0].arguments[0].where.status, "PENDING_VERIFICATION");
  assert.deepEqual(findMany.mock.calls[0].arguments[0].where.appointment, { bookingPath: "APPOINTMENT" });
});

test("pages clamp after records leave the view, including an empty filtered view", async t => {
  const { findMany } = fixture(t, { history: 6, worklist: 0 });
  const result = await listPayments("staff", { page: 9, pageSize: 10, view: "HISTORY" });
  assert.deepEqual(result.pageInfo, { page: 1, pageSize: 10, pageCount: 1, total: 6 });
  assert.equal(findMany.mock.calls[0].arguments[0].skip, 0);
  assert.deepEqual((await listPayments("staff", { page: 9, pageSize: 10, view: "WORKLIST" })).pageInfo,
    { page: 1, pageSize: 10, pageCount: 1, total: 0 });
});

test("inactive staff cannot read paginated payment records", async t => {
  const { transaction } = fixture(t, { active: false });
  await assert.rejects(listPayments("staff", { page: 1 }), { statusCode: 404 });
  assert.equal(transaction.mock.calls.length, 0);
});

test("combined staff records include both readable statuses and paginate their combined total", async t => {
  const { findMany } = fixture(t);
  const query = paymentQuerySchema.parse({ page: "4", pageSize: "10", view: "ALL", doctorId, type: "MEDICAL_REQUEST" });
  const result = await listPayments("staff", query);
  assert.deepEqual(result.pageInfo, { page: 4, pageSize: 10, pageCount: 4, total: 37 });
  const lookup = findMany.mock.calls[0].arguments[0];
  assert.deepEqual(lookup.where.status, { in: ["VERIFIED", "PENDING_VERIFICATION"] });
  assert.deepEqual(lookup.where.medicalRequestId, { not: null });
  assert.deepEqual(lookup.where.OR[0], { appointment: { doctorId } });
  assert.equal(lookup.skip, 30);
  assert.equal(lookup.take, 10);
});

test("cash and online filters combine with doctor/type scope before counts and pagination", async t => {
  const { count, findMany } = fixture(t);
  for (const channel of ["CASH", "ONLINE", "ALL"]) {
    await getPayments({ auth: { userId: "staff" }, query: { channel, page: "2", pageSize: "10", view: "ALL", doctorId, type: "APPOINTMENT" } }, { json: () => {} });
    const lookup = findMany.mock.calls.at(-1).arguments[0];
    assert.deepEqual(lookup.where.appointment, { bookingPath: "APPOINTMENT" });
    assert.deepEqual(lookup.where.OR[0], { appointment: { doctorId } });
    assert.deepEqual(lookup.where.status, { in: ["VERIFIED", "PENDING_VERIFICATION"] });
    const expected = channel === "CASH" ? [{ method: "CASH" }]
      : channel === "ONLINE" ? [{ OR: [
        { method: "ONLINE" },
        { method: { in: ["CARD", "E_WALLET"] }, OR: [
          { paymongoPaymentId: { not: null } },
          { paymongoCheckoutSessionId: { not: null } },
          { paymongoPaymentIntentId: { not: null } },
        ] },
      ] }] : undefined;
    assert.deepEqual(lookup.where.AND, expected);
    for (const call of count.mock.calls.slice(-2)) {
      assert.deepEqual(call.arguments[0].where.AND, expected);
      assert.deepEqual(call.arguments[0].where.OR, lookup.where.OR);
    }
    assert.equal(lookup.skip, 10);
  }
});

test("staff date ranges require two valid dates in order", async () => {
  for (const query of [
    { dateFrom: "2026-10-20" },
    { dateTo: "2026-10-20" },
    { dateFrom: "2026-10-21", dateTo: "2026-10-20" },
    { dateFrom: "2026-02-30", dateTo: "2026-03-01" },
  ]) {
    await assert.rejects(getPayments({ query, auth: { userId: "staff" } }, {
      json: () => assert.fail("Invalid payment ranges must be rejected."),
    }), { name: "ZodError" });
  }
});

test("staff dates use hospital midnight and filter paid or verification time before counts and paging", async t => {
  const { count, findMany } = fixture(t);
  await getPayments({
    auth: { userId: "staff" },
    query: {
      dateFrom: "2026-10-20", dateTo: "2026-10-20", page: "2",
      channel: "CASH", doctorId, type: "MEDICAL_REQUEST", view: "ALL",
    },
  }, { json: () => {} });
  const where = findMany.mock.calls[0].arguments[0].where;
  const range = {
    gte: new Date("2026-10-19T16:00:00.000Z"),
    lt: new Date("2026-10-20T16:00:00.000Z"),
  };
  assert.deepEqual(where.AND, [
    { method: "CASH" },
    { OR: [{ paidAt: range }, { paidAt: null, verifiedAt: range }] },
  ]);
  assert.deepEqual(where.medicalRequestId, { not: null });
  assert.deepEqual(where.OR[0], { appointment: { doctorId } });
  for (const call of count.mock.calls) {
    assert.deepEqual(call.arguments[0].where.AND, where.AND);
  }
});
