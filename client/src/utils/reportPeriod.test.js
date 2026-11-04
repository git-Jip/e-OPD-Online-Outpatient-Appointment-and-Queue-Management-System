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

test("current day uses the hospital date and ignores previous date selections", () => {
  assert.deepEqual(getReportDateRange("THIS_DAY", values, new Date("2026-11-03T16:01:00Z")), {
    dateFrom: "2026-11-04",
    dateTo: "2026-11-04",
  });
});

test("current week runs Monday through Sunday across a year boundary", () => {
  assert.deepEqual(getReportDateRange("THIS_WEEK", values, new Date("2026-12-31T16:01:00Z")), {
    dateFrom: "2026-12-28",
    dateTo: "2027-01-03",
  });
});

test("current month includes every day of the hospital calendar month", () => {
  assert.deepEqual(getReportDateRange("THIS_MONTH", values, new Date("2024-01-31T16:01:00Z")), {
    dateFrom: "2024-02-01",
    dateTo: "2024-02-29",
  });
});
