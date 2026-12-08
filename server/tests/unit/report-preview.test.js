import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import ExcelJS from "exceljs";
import { gatewayMethodDetail, paymentMethodLabel } from "../../../shared/paymentMethods.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "report-preview-test-key-at-least-32-characters";
const directory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-ephemeral-reports-"));
process.env.EXPORT_DIRECTORY = directory;
const { prisma } = await import("../../src/config/prisma.js");
const { createReport, exportReportPreview } = await import("../../src/services/staffOperationsService.js");
const { signReportPreview, readReportPreview } = await import("../../src/services/reportPreviewService.js");
const { retainedArtifactStorage } = await import("../../src/services/retainedArtifactStorage.js");

function replace(t, target, method, implementation) {
  const previous = target[method];
  target[method] = t.mock.fn(implementation);
  t.after(() => { target[method] = previous; });
  return target[method];
}

test("preview tokens reject tampering, another staff member, expiry, and oversized reports", () => {
  const report = { rows: [{ patient: "Fictional Patient", paid: "125.50" }] };
  const token = signReportPreview("staff-one", report, 1000);
  assert.deepEqual(readReportPreview("staff-one", token, 2000), report);
  for (const [owner, value, now] of [
    ["staff-two", token, 2000], ["staff-one", token, 1_801_000],
    ["staff-one", `${token[0] === "A" ? "B" : "A"}${token.slice(1)}`, 2000],
    ["staff-one", `${token}.extra`, 2000], ["staff-one", "invalid", 2000],
  ]) assert.throws(() => readReportPreview(owner, value, now), { statusCode: 409 });
  assert.throws(() => signReportPreview("staff-one", { rows: ["x".repeat(8 * 1024 * 1024)] }), { statusCode: 400 });
});

test("payment labels use gateway evidence, including QR payer institutions, without guessing historical wallets", () => {
  for (const [source, expected] of [
    [{ type: "gcash" }, "GCash"], [{ type: "paymaya" }, "Maya"], [{ type: "grab_pay" }, "GrabPay"],
    [{ type: "card" }, "Card"], [{ type: "qrph" }, "QR Ph"],
    [{ type: "qrph", provider: { bank_institution_code: "GXCHPHM2XXX" } }, "GCash (QR Ph)"],
    [{ type: "qrph", provider: { bank_institution_code: "PAPHPHM1XXX" } }, "Maya (QR Ph)"],
    [{ type: "qrph", provider: { bank_institution_code: "UNKNOWN" } }, "QR Ph"],
    [{ type: "dob", provider: "ubp" }, "UnionBank online banking"],
  ]) assert.equal(paymentMethodLabel({ method: "E_WALLET", paymongoPaymentMethodType: gatewayMethodDetail(source) }), expected);
  assert.equal(paymentMethodLabel({ method: "E_WALLET" }), "E-wallet (not recorded)");
  assert.equal(paymentMethodLabel({ method: "CASH" }), "Cash");
  assert.equal(paymentMethodLabel({ method: "FULL_DISCOUNT" }), "Full discount");
});

test("preview and both downloads keep rows in memory, preserve totals and metadata, and never save report artifacts", async t => {
  replace(t, prisma.oPDStaff, "findUnique", async () => ({ isActive: true, firstName: "Fixture", lastName: "Staff", position: "OPD Staff" }));
  replace(t, prisma.auditTrail, "create", async () => ({}));
  replace(t, prisma.report, "create", async () => assert.fail("Report records must not be created."));
  replace(t, prisma.report, "update", async () => assert.fail("Report records must not be updated."));
  replace(t, retainedArtifactStorage, "store", async () => assert.fail("Report files must not be retained."));
  const query = replace(t, prisma.paymentRecord, "findMany", async () => [{
    createdAt: new Date("2026-12-08T02:00:00Z"), amountDue: 200, amountPaid: 200, method: "E_WALLET",
    paymongoPaymentMethodType: "paymaya", appointment: { patient: { firstName: "Fictional", lastName: "Patient" }, doctor: { firstName: "Sample", lastName: "Doctor" } },
  }]);
  const preview = await createReport("staff-one", { type: "PAYMENTS", channel: "ONLINE" });
  assert.equal(preview.id, undefined);
  assert.equal(preview.rows[0].method, "Maya");
  assert.deepEqual(preview.summary.values, { due: "200.00", paid: "200.00" });
  await assert.rejects(exportReportPreview("staff-two", { token: preview.exportToken, format: "PDF" }), { statusCode: 409 });
  const pdf = await exportReportPreview("staff-one", { token: preview.exportToken, format: "PDF" });
  assert.equal(pdf.body.subarray(0, 5).toString(), "%PDF-");
  const spreadsheet = await exportReportPreview("staff-one", { token: preview.exportToken, format: "XLSX" });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(spreadsheet.body);
  assert.match(JSON.stringify(workbook.worksheets[0].getSheetValues()), /Fictional Patient|Maya/);
  assert.equal(Math.floor(workbook.created.getTime() / 1000), Math.floor(new Date(preview.generatedAt).getTime() / 1000));
  assert.equal(query.mock.calls.length, 1, "Neither export should rerun the report query.");
  assert.deepEqual(await fs.readdir(directory), [], "No report output should be left on the server.");
});

test("empty reports keep zero totals and both formats remain downloadable", async t => {
  replace(t, prisma.oPDStaff, "findUnique", async () => ({ isActive: true, firstName: "Fixture", lastName: "Staff" }));
  replace(t, prisma.auditTrail, "create", async () => ({}));
  for (const [type, model] of [["APPOINTMENTS", "appointment"], ["QUEUE", "queue"], ["PAYMENTS", "paymentRecord"], ["DOCTOR_SCHEDULES", "doctorSchedule"]]) {
    replace(t, prisma[model], "findMany", async () => []);
    const preview = await createReport("staff-one", { type });
    assert.equal(preview.rows.length, 0);
    if (type === "PAYMENTS") assert.deepEqual(preview.summary.values, { due: "0.00", paid: "0.00" });
    else assert.match(preview.summary.label, /^Total: 0 /);
    for (const format of ["PDF", "XLSX"]) assert.ok((await exportReportPreview("staff-one", { token: preview.exportToken, format })).body.length > 100);
  }
});
