import assert from "node:assert/strict";
import test from "node:test";
import { paymentQuerySchema } from "../../src/common/validators/operationsSchemas.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";

const { prisma } = await import("../../src/config/prisma.js");
const { listPayments } = await import("../../src/services/staffOperationsService.js");
const doctorId = "11111111-1111-4111-8111-111111111111";
const doctorScope = [
  { appointment: { doctorId } },
  { medicalRequest: { OR: [{ doctorId }, { doctorId: null, appointment: { doctorId } }] } },
];

function mockMethod(t, model, name, implementation) {
  const original = model[name];
  const replacement = t.mock.fn(implementation);
  model[name] = replacement;
  t.after(() => { model[name] = original; });
  return replacement;
}

test("staff payment query validates an optional doctor identifier", () => {
  assert.equal(paymentQuerySchema.parse({ doctorId }).doctorId, doctorId);
  assert.equal(paymentQuerySchema.parse({}).doctorId, undefined);
  for (const value of ["", "doctor-name", [doctorId]]) {
    assert.equal(paymentQuerySchema.safeParse({ doctorId: value }).success, false);
  }
});

test("staff payment lookup combines doctor, type, and status before the record limit", async (t) => {
  mockMethod(t, prisma.oPDStaff, "findUnique", async () => ({ isActive: true }));
  const lookup = mockMethod(t, prisma.paymentRecord, "findMany", async () => []);
  for (const [type, source] of [
    ["ALL", {}],
    ["APPOINTMENT", { appointment: { bookingPath: "APPOINTMENT" } }],
    ["SCHEDULE", { appointment: { bookingPath: "SCHEDULE" } }],
    ["MEDICAL_REQUEST", { medicalRequestId: { not: null } }],
  ]) {
    await listPayments("staff-user", { doctorId, type, status: "VERIFIED" });
    const query = lookup.mock.calls.at(-1).arguments[0];
    assert.deepEqual(query.where, { status: "VERIFIED", ...source, OR: doctorScope });
    assert.equal(query.take, 300);
  }
  await listPayments("staff-user", { type: "ALL" });
  assert.deepEqual(lookup.mock.calls.at(-1).arguments[0].where, { status: undefined });
});

test("doctor filtering still requires an active staff profile", async (t) => {
  mockMethod(t, prisma.oPDStaff, "findUnique", async () => null);
  const lookup = mockMethod(t, prisma.paymentRecord, "findMany", async () => []);
  await assert.rejects(listPayments("inactive-staff", { doctorId }), { statusCode: 404 });
  assert.equal(lookup.mock.calls.length, 0);
});
