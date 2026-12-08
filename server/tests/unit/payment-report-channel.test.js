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
const { exportReportPreview } = await import("../../src/services/staffOperationsService.js");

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
  payment("GatewayWallet", "E_WALLET", { paymongoPaymentIntentId: "pi_fixture", paymongoPaymentMethodType: "gcash" }),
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

test("cash and online previews and exports share classification, date scope, totals, and actual wallet names", async t => {
  replace(t, prisma.oPDStaff, "findUnique", async () => ({ isActive: true, firstName: "Test", lastName: "Staff", position: "OPD Staff" }));
  const query = replace(t, prisma.paymentRecord, "findMany", async ({ where }) => records.filter(row => matches(row, where)));
  replace(t, prisma.report, "create", async () => assert.fail("A preview must not create a report record."));
  replace(t, prisma.report, "update", async () => assert.fail("A direct export must not save a report record."));
  const audit = replace(t, prisma.auditTrail, "create", async () => ({}));
  for (const channel of ["CASH", "ONLINE", "ALL"]) {
    let preview;
    await generateReport({ auth: { userId: "staff-fixture" }, body: { type: "PAYMENTS", channel, dateFrom: "2026-10-31", dateTo: "2026-10-31" } }, {
      status: code => { assert.equal(code, 201); return { json: value => { preview = value.report; } }; },
    });
    assert.equal(preview.id, undefined);
    assert.ok(preview.exportToken);
    assert.deepEqual(preview.filters, { dateFrom: "2026-10-31", dateTo: "2026-10-31", channel });
    const lookup = query.mock.calls.at(-1).arguments[0];
    assert.equal(lookup.where.createdAt.gte.toISOString(), "2026-10-30T16:00:00.000Z");
    assert.equal(lookup.where.createdAt.lt.toISOString(), "2026-10-31T16:00:00.000Z");
    assert.equal(lookup.where.status, undefined, "Reports retain unpaid balances.");
    const expected = channel === "CASH" ? ["Cash Example"] : channel === "ONLINE"
      ? ["Online Example", "GatewayCard Example", "GatewayWallet Example"]
      : records.filter(row => !["OldCash", "FutureOnline"].includes(row.id)).map(row => `${row.id} Example`);
    assert.deepEqual(preview.rows.map(row => row.patient), expected);
    assert.deepEqual(preview.headers.map(header => header.key), ["date", "patient", "doctor", "paid", "method"]);
    if (channel !== "CASH") assert.equal(preview.rows.find(row => row.patient === "GatewayWallet Example").method, "GCash");
    const readCount = query.mock.calls.length;
    for (const format of ["XLSX", "PDF"]) {
      const result = await exportReportPreview("staff-fixture", { token: preview.exportToken, format });
      assert.equal(query.mock.calls.length, readCount, "Exports must use the preview, not a later database query.");
      assert.ok(result.fileName.endsWith(format === "PDF" ? ".pdf" : ".xlsx"));
      const workbook = new ExcelJS.Workbook();
      if (format === "XLSX") await workbook.xlsx.load(result.body);
      const text = format === "PDF" ? pdfText(result.body) : JSON.stringify(workbook.worksheets[0].getSheetValues());
      for (const name of expected) assert.ok(text.includes(name), `${format} must contain ${name}`);
      assert.doesNotMatch(text, /Amount Due|Status|VERIFIED|UNPAID|E_WALLET/u);
      if (channel !== "CASH") assert.match(text, /GCash/u);
      if (format === "XLSX") {
        assert.equal(workbook.creator, "Test Staff - OPD Staff");
        const sheet = workbook.worksheets[0];
        assert.equal(sheet.getImages().length, 1);
        assert.equal(sheet.getCell(11 + expected.length, 1).value, "Total");
        assert.equal(sheet.getCell(11 + expected.length, 4).value, Number(preview.summary.values.paid));
        await fs.writeFile(path.join(directory, `${channel.toLowerCase()}.xlsx`), result.body);
      } else {
        assert.match(text, /Total/u);
        await fs.writeFile(path.join(directory, `${channel.toLowerCase()}.pdf`), result.body);
      }
      assert.equal(audit.mock.calls.at(-1).arguments[0].data.newValues.channel, channel);
      assert.equal(audit.mock.calls.at(-1).arguments[0].data.newValues.rows, expected.length);
    }
  }
  console.log(`Payment report fixtures saved for visual review: ${directory}`);
});
