import assert from "node:assert/strict";
import test from "node:test";
import { patientPaymentQuerySchema } from "../../src/common/validators/paymentSchemas.js";

test("payment query accepts combined history filters and empty date bounds", () => {
  const query = patientPaymentQuerySchema.parse({
    page: "2", pageSize: "10", view: "HISTORY", type: "MEDICAL_REQUEST",
    method: "FULL_DISCOUNT", dateFrom: "2026-10-01", dateTo: "2026-10-01",
  });
  assert.equal(query.page, 2);
  assert.equal(query.method, "FULL_DISCOUNT");
  assert.equal(patientPaymentQuerySchema.safeParse({ dateFrom: "", dateTo: "" }).success, true);
  assert.deepEqual(patientPaymentQuerySchema.parse({}), {});
});

test("payment query rejects invalid dates, ranges, types and methods", () => {
  for (const query of [
    { dateFrom: "2026-02-29" }, { dateTo: "yesterday" },
    { dateFrom: "2026-10-02", dateTo: "2026-10-01" },
    { type: "OTHER" }, { method: "OTHER" },
  ]) {
    assert.equal(patientPaymentQuerySchema.safeParse(query).success, false);
  }
});
