import assert from "node:assert/strict";
import test from "node:test";
import { getReportDateRange } from "./reportPeriod.js";

const values = {
  day: "2026-10-19",
  month: "2024-02",
  dateFrom: "2026-10-01",
  dateTo: "2026-10-18",
};

test("daily and custom report periods preserve their selected dates", () => {
  assert.deepEqual(getReportDateRange("DAILY", values), {
    dateFrom: "2026-10-19",
    dateTo: "2026-10-19",
  });
  assert.deepEqual(getReportDateRange("CUSTOM", values), {
    dateFrom: "2026-10-01",
    dateTo: "2026-10-18",
  });
  assert.deepEqual(getReportDateRange("ALL", values), {
    dateFrom: "",
    dateTo: "",
  });
});

test("weekly periods run Monday through Sunday across a year boundary", () => {
  assert.deepEqual(getReportDateRange("WEEKLY", { ...values, day: "2027-01-01" }), {
    dateFrom: "2026-12-28",
    dateTo: "2027-01-03",
  });
});

test("monthly periods include the leap-day end of February", () => {
  assert.deepEqual(getReportDateRange("MONTHLY", values), {
    dateFrom: "2024-02-01",
    dateTo: "2024-02-29",
  });
});
