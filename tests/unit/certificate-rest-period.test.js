import assert from "node:assert/strict";
import { test } from "node:test";
import { certificateRestPeriodError, formatCertificateRestClause } from "../../shared/certificateRestPeriod.js";

test("legacy and explicitly cleared rest periods add no recommendation", () => {
  for (const value of [undefined, null]) {
    assert.equal(certificateRestPeriodError(value), "");
    assert.equal(formatCertificateRestClause(value), "");
  }
});

test("duration wording follows the selected number and unit without adding dates", () => {
  for (const [unit, singular] of [["DAY", "day"], ["WEEK", "week"], ["MONTH", "month"]]) {
    for (const count of [1, 2, 14]) {
      const period = Object.freeze({ type: "DURATION", count, unit });
      assert.equal(certificateRestPeriodError(period), "");
      assert.equal(formatCertificateRestClause(period), `, who is advised to rest for ${count} ${singular}${count === 1 ? "" : "s"}`);
    }
  }
});

test("durations reject non-positive, fractional, unsafe or non-number counts", () => {
  for (const count of [0, -1, 0.5, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, "1", "", null, undefined]) {
    assert.ok(certificateRestPeriodError({ type: "DURATION", count, unit: "DAY" }), String(count));
  }
  for (const unit of ["DAYS", "YEAR", "week", "", null, undefined, ["WEEK"], {}]) {
    assert.ok(certificateRestPeriodError({ type: "DURATION", count: 1, unit }), JSON.stringify(unit));
  }
});

test("date-range wording uses only the selected inclusive dates", () => {
  const period = Object.freeze({ type: "DATE_RANGE", from: "2026-11-12", to: "2026-11-18" });
  assert.equal(certificateRestPeriodError(period), "");
  assert.equal(formatCertificateRestClause(period), ", who is advised to rest from November 12, 2026 to November 18, 2026, inclusive");
});

test("same-day and leap-day ranges are valid without calculating a duration", () => {
  const sameDay = { type: "DATE_RANGE", from: "2028-02-29", to: "2028-02-29" };
  assert.equal(certificateRestPeriodError(sameDay), "");
  assert.equal(formatCertificateRestClause(sameDay), ", who is advised to rest from February 29, 2028 to February 29, 2028, inclusive");
  assert.equal(certificateRestPeriodError({ type: "DATE_RANGE", from: "2026-12-31", to: "2027-01-01" }), "");
});

test("ranges reject missing, impossible, non-calendar or reversed dates", () => {
  for (const invalid of [
    { from: "2026-11-18", to: "2026-11-12" },
    { from: "2026-02-29", to: "2026-03-01" },
    { from: "2026-04-31", to: "2026-05-01" },
    { from: "2026-13-01", to: "2027-01-01" },
    { from: "2026-11-12T00:00:00Z", to: "2026-11-18" },
    { from: "2026-1-2", to: "2026-11-18" },
    { from: "", to: "2026-11-18" },
    { from: "2026-11-12", to: "" },
    { from: null, to: "2026-11-18" },
    { from: "2026-11-12" },
    { to: "2026-11-18" },
  ]) assert.ok(certificateRestPeriodError({ type: "DATE_RANGE", ...invalid }), JSON.stringify(invalid));
});

test("rest periods reject unsupported shapes and mixed duration/range fields", () => {
  for (const value of [
    {}, [], false, "1 week", 1,
    { type: "NONE" },
    { type: "DURATION", count: 1, unit: "WEEK", from: "2026-11-12", to: "2026-11-18" },
    { type: "DATE_RANGE", from: "2026-11-12", to: "2026-11-18", count: 1, unit: "WEEK" },
  ]) assert.ok(certificateRestPeriodError(value), JSON.stringify(value));
});
