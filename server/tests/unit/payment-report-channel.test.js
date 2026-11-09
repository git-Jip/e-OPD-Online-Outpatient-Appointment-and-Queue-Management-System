import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pdfStreams } from "../helpers/pdfStreams.js";
import ExcelJS from "exceljs";
import { createReportSchema } from "../../src/common/validators/operationsSchemas.js";

const directory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-payment-report-channel-"));
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
process.env.EXPORT_DIRECTORY = directory;
const { prisma } = await import("../../src/config/prisma.js");
const { generateReport } = await import("../../src/controllers/staffOperationsController.js");

function replace(t, model, key, implementation) {
  const original = model[key];
  const replacement = t.mock.fn(implementation);
  model[key] = replacement;
  t.after(() => { model[key] = original; });
  return replacement;
}

function matches(row, where) {
  return Object.entries(where).every(([key, filter]) => {
    if (filter === undefined) return true;
    if (key === "AND") return filter.every(part => matches(row, part));
    if (key === "OR") return filter.some(part => matches(row, part));
    if (key === "createdAt") return (!filter.gte || row[key] >= filter.gte) && (!filter.lt || row[key] < filter.lt);
    if (typeof filter === "string") return row[key] === filter;
    if (filter.in) return filter.in.includes(row[key]);
    if (filter.not === null) return row[key] != null;
    assert.fail(`Unhandled query condition: ${key}`);
  });
}

function pdfText(bytes) {
  return pdfStreams(bytes).flatMap(content =>
    [...content.matchAll(/\[([^\]]+)\]\s*TJ/gu)].map(run =>
      [...run[1].matchAll(/<([0-9A-Fa-f]+)>/gu)].map(part => Buffer.from(part[1], "hex").toString("latin1")).join("")),
  ).join("\n");
}

const payment = (name, method, extra = {}) => ({
  id: name, method, createdAt: new Date("2026-10-31T01:00:00Z"), amountDue: 200,
  amountPaid: method === "CASH" ? 0 : 200, status: method === "CASH" ? "UNPAID" : "VERIFIED",
  appointment: { patient: { firstName: name, lastName: "Example" }, doctor: { firstName: "Doctor", lastName: "Fixture" } },
  ...extra,
});
const records = [
  payment("Cash", "CASH"),
  payment("Online", "ONLINE", { appointment: null, medicalRequest: { patient: { firstName: "Online", lastName: "Example" }, doctor: { firstName: "Doctor", lastName: "Fixture" } } }),
  payment("GatewayCard", "CARD", { paymongoPaymentId: "pay_fixture" }),
  payment("GatewayWallet", "E_WALLET", { paymongoPaymentIntentId: "pi_fixture" }),
  payment("OnsiteCard", "CARD"), payment("OnsiteWallet", "E_WALLET"),
  payment("FullDiscount", "FULL_DISCOUNT", { amountDue: 0, amountPaid: 0 }),
  payment("OldCash", "CASH", { createdAt: new Date("2026-10-30T15:59:59Z") }),
  payment("FutureOnline", "ONLINE", { createdAt: new Date("2026-10-31T16:00:00Z") }),
];

test("report payment methods validate without accepting hidden filters on other report types", () => {
  for (const channel of ["ALL", "CASH", "ONLINE"]) assert.equal(createReportSchema.parse({ type: "PAYMENTS", channel }).channel, channel);
  for (const input of [{ type: "PAYMENTS", channel: "CARD" }, { type: "QUEUE", channel: "ONLINE" }, { type: "PAYMENTS", channel: ["CASH"] }, { type: "PAYMENTS", format: "CSV" }]) {
    assert.equal(createReportSchema.safeParse(input).success, false);
  }
  assert.equal(createReportSchema.safeParse({ type: "APPOINTMENTS" }).success, true);
});

test("cash and online report exports share list classification, date scope, stored filters and audit", async t => {
  const reports = new Map();
  replace(t, prisma.oPDStaff, "findUnique", async () => ({ isActive: true, firstName: "Test", lastName: "Staff", position: "OPD Staff" }));
  const query = replace(t, prisma.paymentRecord, "findMany", async ({ where }) => records.filter(row => matches(row, where)));
  replace(t, prisma.report, "create", async ({ data }) => {
    const row = { ...data, id: `report-${reports.size}`, status: "GENERATING", createdAt: new Date(), generatedAt: null };
    reports.set(row.id, row); return row;
  });
  replace(t, prisma.report, "update", async ({ where, data }) => {
    const row = { ...reports.get(where.id), ...data }; reports.set(row.id, row); return row;
  });
  const audit = replace(t, prisma.auditTrail, "create", async () => ({}));
  for (const format of ["XLSX", "PDF"]) for (const channel of ["CASH", "ONLINE"]) {
    let result;
    await generateReport({ auth: { userId: "staff-fixture" }, body: { type: "PAYMENTS", format, channel, dateFrom: "2026-10-31", dateTo: "2026-10-31" } }, {
      status: code => { assert.equal(code, 201); return { json: value => { result = value.report; } }; },
    });
    assert.equal(result.status, "READY");
    assert.deepEqual(result.filters, { dateFrom: "2026-10-31", dateTo: "2026-10-31", channel });
    assert.ok(result.fileName.startsWith(`payments-${channel.toLowerCase()}-`));
    const lookup = query.mock.calls.at(-1).arguments[0];
    assert.equal(lookup.where.createdAt.gte.toISOString(), "2026-10-30T16:00:00.000Z");
    assert.equal(lookup.where.createdAt.lt.toISOString(), "2026-10-31T16:00:00.000Z");
    assert.equal(lookup.where.status, undefined, "existing reports still include unpaid records");
    const saved = reports.get(result.id);
    const bytes = await fs.readFile(saved.storagePath);
    const workbook = new ExcelJS.Workbook();
    if (format === "XLSX") await workbook.xlsx.load(bytes);
    const text = format === "PDF" ? pdfText(bytes) : JSON.stringify(workbook.worksheets[0].getSheetValues());
    if (format === "XLSX") {
      assert.ok(result.fileName.endsWith(".xlsx"));
      assert.equal(workbook.creator, "Test Staff - OPD Staff");
      assert.equal(Math.floor(workbook.created.getTime() / 1000), Math.floor(new Date(result.generatedAt).getTime() / 1000));
      assert.equal(workbook.worksheets[0].getImages().length, 1);
      const sheet = workbook.worksheets[0];
      const count = channel === "CASH" ? 1 : 3;
      assert.equal(sheet.columnCount, 6);
      assert.equal(sheet.getCell(11 + count, 1).value, "Total");
      assert.equal(sheet.getCell(11 + count, 4).value, 200 * count);
      assert.equal(sheet.getCell(11 + count, 5).value, channel === "CASH" ? 0 : 600);
    }
    const expected = channel === "CASH" ? ["Cash Example"] : ["Online Example", "GatewayCard Example", "GatewayWallet Example"];
    for (const name of expected) assert.ok(text.includes(name), `${format} must contain ${name}:\n${text}`);
    for (const row of records) {
      const name = `${row.id} Example`;
      if (!expected.includes(name)) assert.equal(text.includes(name), false, `${format} must exclude ${name}`);
    }
    if (format === "PDF") {
      assert.match(text, new RegExp(`${channel === "CASH" ? "Cash" : "Online"} Payments Report`, "u"));
      assert.match(text, /Test Staff/u);
      assert.match(text, /Total/u);
      assert.match(text, channel === "CASH" ? /PHP 0\.00/u : /PHP 600\.00/u);
    }
    assert.doesNotMatch(text, /Status|VERIFIED|UNPAID/u);
    assert.equal(audit.mock.calls.at(-1).arguments[0].data.newValues.channel, channel);
    assert.equal(audit.mock.calls.at(-1).arguments[0].data.newValues.rows, expected.length);
  }
  let all;
  await generateReport({ auth: { userId: "staff-fixture" }, body: { type: "PAYMENTS", dateFrom: "2026-10-31", dateTo: "2026-10-31" } }, {
    status: () => ({ json: value => { all = value.report; } }),
  });
  assert.equal(all.filters.channel, "ALL");
  assert.equal(all.format, "XLSX");
  const allWorkbook = new ExcelJS.Workbook();
  await allWorkbook.xlsx.readFile(reports.get(all.id).storagePath);
  const allText = JSON.stringify(allWorkbook.worksheets[0].getSheetValues());
  for (const name of ["OnsiteCard", "OnsiteWallet", "FullDiscount"]) assert.ok(allText.includes(`${name} Example`));
  assert.equal(query.mock.calls.at(-1).arguments[0].where.method, undefined);
  console.log(`Payment report fixtures saved for visual review: ${directory}`);
});
