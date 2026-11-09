import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { renderReportXlsx } from "../../src/services/reportXlsxService.js";

const directory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-report-xlsx-test-"));
const generatedAt = new Date("2026-10-30T17:04:00.000Z");
const generatedBy = { name: "Test Full Middle Staff Jr.", position: "OPD Staff" };
const baseReport = {
  generatedAt,
  generatedBy,
  headers: [
    { key: "date", label: "Date" },
    { key: "patient", label: "Patient" },
    { key: "doctor", label: "Doctor" },
    { key: "diagnosis", label: "Diagnosis" },
  ],
  rows: [{ date: "2026-10-31", patient: "Test Patient", doctor: "Test Doctor", diagnosis: "Routine visit" }],
};

async function readReport(filename, options) {
  const storagePath = path.join(directory, filename);
  await renderReportXlsx({ ...baseReport, ...options, storagePath });
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(storagePath);
  return { workbook, sheet: workbook.getWorksheet("Report") };
}

function assertLogoFitsBand(workbook, sheet, logoColumnCount) {
  const [image] = sheet.getImages();
  assert.equal(sheet.getImages().length, 1);
  assert.equal(image.range.editAs, "absolute");
  const columnPixels = (column) => Math.floor(sheet.getColumn(column).width * 7 + 5);
  const rowPixels = (row) => sheet.getRow(row).height * 4 / 3;
  const left = Array.from({ length: image.range.tl.nativeCol }, (_, index) => columnPixels(index + 1))
    .reduce((sum, width) => sum + width, 0) + image.range.tl.nativeColOff / 9525;
  const top = Array.from({ length: image.range.tl.nativeRow }, (_, index) => rowPixels(index + 1))
    .reduce((sum, height) => sum + height, 0) + image.range.tl.nativeRowOff / 9525;
  const bandRight = Array.from({ length: logoColumnCount }, (_, index) => columnPixels(index + 1))
    .reduce((sum, width) => sum + width, 0);
  const bandTop = rowPixels(1);
  const bandBottom = [1, 2, 3, 4].reduce((sum, row) => sum + rowPixels(row), 0);
  assert.ok(image.range.ext.width > 0 && image.range.ext.height > 0);
  assert.ok(left >= 0 && top >= bandTop, "logo starts inside rows 2–4");
  assert.ok(left + image.range.ext.width <= bandRight, "logo fits its column band");
  assert.ok(top + image.range.ext.height <= bandBottom, "logo fits above the report metadata");
  const logo = workbook.getImage(image.imageId);
  assert.equal(logo.extension, "png");
  assert.ok(logo.buffer.length > 0);
}

function assertOpaqueColors(sheet) {
  sheet.eachRow((row) => row.eachCell((cell) => {
    const colors = [cell.font?.color, cell.fill?.fgColor, cell.fill?.bgColor];
    for (const edge of Object.values(cell.border ?? {})) colors.push(edge.color);
    for (const color of colors) {
      if (color?.argb) assert.match(color.argb, /^[0-9A-F]{8}$/u, `${cell.address} uses an opaque ARGB color`);
    }
  }));
}

try {
  const variants = [
    ["APPOINTMENTS", undefined, "Appointments Report"],
    ["QUEUE", undefined, "Queue Report"],
    ["PAYMENTS", undefined, "Payments Report"],
    ["PAYMENTS", "CASH", "Cash Payments Report"],
    ["PAYMENTS", "ONLINE", "Online Payments Report"],
    ["DOCTOR_SCHEDULES", undefined, "Doctor Schedules Report"],
    ["PATIENT_VISITS", undefined, "Completed Patient Visits Report"],
  ];
  for (const [type, channel, title] of variants) {
    const { workbook, sheet } = await readReport(`${type}-${channel ?? "ALL"}.xlsx`, {
      type,
      channel,
      dateFrom: "2026-10-01",
      dateTo: "2026-10-31",
    });
    assert.equal(workbook.worksheets.length, 1);
    assert.equal(workbook.title, title);
    assert.equal(workbook.creator, "Test Full Middle Staff Jr. - OPD Staff");
    assert.equal(workbook.created.toISOString(), generatedAt.toISOString());
    assert.equal(sheet.getCell("C2").value, "OUTPATIENT DEPARTMENT");
    assert.equal(sheet.getCell("C3").value, title);
    assert.equal(sheet.getCell("D4").master.address, "C3");
    assert.equal(sheet.getCell("A6").value, "Reporting period");
    assert.equal(sheet.getCell("C6").value, "2026-10-01 to 2026-10-31");
    assert.equal(sheet.getCell("A7").value, "Created");
    assert.equal(sheet.getCell("C7").value, "October 31, 2026 at 1:04 AM");
    assert.equal(sheet.getCell("A8").value, "Created by");
    assert.equal(sheet.getCell("C8").value, "Test Full Middle Staff Jr. - OPD Staff");
    assert.equal(sheet.getCell("A10").value, "Date");
    assert.equal(sheet.getCell("D11").value, "Routine visit");
    assert.equal(sheet.getColumn("D").width, 68);
    assert.equal(sheet.getColumn("B").width, 40);
    assert.equal(sheet.getColumn("C").width, 40);
    assert.equal(sheet.getCell("D11").alignment.wrapText, true);
    assert.equal(sheet.getCell("D11").alignment.vertical, "middle");
    assert.equal(sheet.views[0].state, "frozen");
    assert.equal(sheet.views[0].ySplit, 10);
    assert.equal(sheet.views[0].zoomScale, 100);
    assert.equal(sheet.autoFilter, "A10:D11");
    assert.match(sheet.getCell("A12").value, /^Total/u);
    const recordLabels = { APPOINTMENTS: "appointment", QUEUE: "queue entry", DOCTOR_SCHEDULES: "schedule", PATIENT_VISITS: "completed visit" };
    assert.equal(sheet.getCell("A12").value, type === "PAYMENTS" ? "Total" : `Total: 1 ${recordLabels[type]}`);
    assert.equal(sheet.getCell("A12").font.bold, true);
    assert.match(sheet.pageSetup.printArea, /12$/u);
    assertLogoFitsBand(workbook, sheet, 2);
    assertOpaqueColors(sheet);
  }

  for (const [filters, range] of [
    [{}, "All dates"],
    [{ dateFrom: "2026-10-01" }, "From 2026-10-01"],
    [{ dateTo: "2026-10-31" }, "Up to 2026-10-31"],
  ]) {
    const { sheet } = await readReport(`empty-${range.split(" ")[0]}.xlsx`, {
      type: "QUEUE",
      rows: [],
      ...filters,
    });
    assert.equal(sheet.getCell("A6").value, "Reporting period");
    assert.equal(sheet.getCell("C6").value, range);
    assert.equal(sheet.getCell("A11").value, "No records matched this report.");
    assert.equal(sheet.autoFilter, "A10:D10");
  }

  for (const count of [1, 2, 3]) {
    const { workbook, sheet } = await readReport(`narrow-${count}.xlsx`, {
      type: "APPOINTMENTS",
      headers: baseReport.headers.slice(0, count),
    });
    assert.equal(sheet.getCell("A5").value, "Appointments Report");
    assert.equal(sheet.getCell("A6").value, "Period covered: All dates");
    assert.equal(sheet.getCell("A7").value, "Created: October 31, 2026 at 1:04 AM");
    assert.equal(sheet.getCell("A8").value, "Created by: Test Full Middle Staff Jr. - OPD Staff");
    assert.equal(sheet.getCell("A11").value, "2026-10-31");
    assertLogoFitsBand(workbook, sheet, count);
    assertOpaqueColors(sheet);
  }

  for (const { headers, titleAddress, titleRows, minimumLines } of [
    { headers: [{ key: "date", label: "Date" }], titleAddress: "A5", titleRows: [5], minimumLines: 5 },
    {
      headers: [
        { key: "date", label: "Date" },
        { key: "time", label: "Time" },
        { key: "start", label: "Start Time" },
        { key: "end", label: "End Time" },
      ],
      titleAddress: "C3",
      titleRows: [3, 4],
      minimumLines: 3,
    },
  ]) {
    const { workbook, sheet } = await readReport(`long-title-${headers.length}.xlsx`, {
      type: "PATIENT_VISITS",
      headers,
    });
    const title = sheet.getCell(titleAddress);
    assert.equal(title.value, "Completed Patient Visits Report");
    assert.equal(title.alignment.wrapText, true);
    const titleHeight = titleRows.reduce((sum, row) => sum + sheet.getRow(row).height, 0);
    assert.ok(titleHeight >= title.font.size * minimumLines, "narrow title bands expand for the larger title font");
    assert.equal(sheet.getCell("A10").value, "Date");
    assert.equal(sheet.getCell("A11").value, "2026-10-31");
    assertLogoFitsBand(workbook, sheet, headers.length >= 4 ? 2 : headers.length);
  }

  const longName = "Full Middle Long Staff Name ".repeat(12).trim();
  const longDiagnosis = `First line\n${"Diagnosis text with complete details ".repeat(28)}\n${"W".repeat(200)}`;
  const formulaText = ["=SUM(1,2)", "+SUM(1,2)", "-SUM(1,2)", "@SUM(1,2)"];
  const { workbook: longWorkbook, sheet: longSheet } = await readReport("long-safe-values.xlsx", {
    type: "PATIENT_VISITS",
    generatedBy: { name: longName, position: "Long Position ".repeat(8).trim() },
    rows: formulaText.map((patient) => ({ date: "2026-10-31", patient, doctor: longName, diagnosis: longDiagnosis })),
  });
  assert.equal(longSheet.getCell("C8").value, longWorkbook.creator);
  assert.ok(longSheet.getRow(8).height > 28);
  assert.ok(longSheet.getRow(11).height > 44);
  assert.equal(longSheet.getCell("D11").value, longDiagnosis);
  assert.equal(longSheet.getCell("D11").alignment.vertical, "top");
  for (const [index, text] of formulaText.entries()) {
    assert.equal(longSheet.getCell(index + 11, 2).value, text);
    assert.equal(longSheet.getCell(index + 11, 2).type, ExcelJS.ValueType.String);
  }
  longSheet.eachRow((row) => row.eachCell((cell) => {
    assert.notEqual(cell.type, ExcelJS.ValueType.Formula);
    assert.notEqual(cell.type, ExcelJS.ValueType.Hyperlink);
  }));

  const { sheet: payments } = await readReport("numeric-payments.xlsx", {
    type: "PAYMENTS",
    headers: [
      { key: "patient", label: "Patient" },
      { key: "due", label: "Amount Due", align: "right" },
      { key: "paid", label: "Amount Paid", align: "right" },
    ],
    rows: [
      { patient: "Test Patient", due: "1234.50", paid: "0.00" },
      { patient: "Second Patient", due: 900, paid: 900 },
    ],
  });
  assert.equal(payments.getCell("B11").value, 1234.5);
  assert.equal(payments.getCell("C11").value, 0);
  assert.equal(payments.getCell("C12").value, 900);
  assert.equal(payments.getCell("B11").type, ExcelJS.ValueType.Number);
  assert.match(payments.getCell("B11").numFmt, /PHP.*#,##0\.00/u);
  assert.equal(payments.getCell("B11").alignment.horizontal, "right");
  assert.equal(payments.getCell("B11").alignment.vertical, "middle");
  assert.equal(payments.getCell("A13").value, "Total");
  assert.equal(payments.getCell("B13").value, 2134.5);
  assert.equal(payments.getCell("C13").value, 900);
  assert.equal(payments.getCell("B13").type, ExcelJS.ValueType.Number);
  assert.match(payments.getCell("B13").numFmt, /PHP.*#,##0\.00/u);
  assert.equal(payments.autoFilter, "A10:C12", "totals stay outside the sortable/filterable records");

  const paymentHeaders = [
    { key: "date", label: "Record Date" },
    { key: "due", label: "Amount Due", align: "right" },
    { key: "paid", label: "Amount Paid", align: "right" },
  ];
  const { sheet: emptyPayments } = await readReport("empty-payments.xlsx", { type: "PAYMENTS", headers: paymentHeaders, rows: [] });
  assert.equal(emptyPayments.getCell("A12").value, "Total");
  assert.equal(emptyPayments.getCell("B12").value, 0);
  assert.equal(emptyPayments.getCell("C12").value, 0);
  const { sheet: cents } = await readReport("decimal-payments.xlsx", {
    type: "PAYMENTS", headers: paymentHeaders,
    rows: [{ due: "0.10", paid: "0.10" }, { due: "0.20", paid: "0.20" }],
  });
  assert.equal(cents.getCell("B13").value, 0.3);

  for (const [type, label] of [["APPOINTMENTS", "appointments"], ["QUEUE", "queue entries"],
    ["DOCTOR_SCHEDULES", "schedules"], ["PATIENT_VISITS", "completed visits"]]) {
    const { sheet } = await readReport(`zero-total-${type}.xlsx`, { type, rows: [] });
    assert.equal(sheet.getCell("A12").value, `Total: 0 ${label}`);
    assert.equal(sheet.getCell("D12").master.address, "A12");
  }

  const missingLogoPath = path.join(directory, "missing-logo.xlsx");
  await assert.rejects(renderReportXlsx({
    ...baseReport,
    type: "APPOINTMENTS",
    logoPath: path.join(directory, "absent.png"),
    storagePath: missingLogoPath,
  }), { code: "ENOENT" });
  await assert.rejects(fs.access(missingLogoPath), { code: "ENOENT" });
  console.log("XLSX professional layout, fitted branding, report identity, dates, wrapped text, literal values, and numeric payments pass.");
} finally {
  for (const filename of await fs.readdir(directory)) await fs.rm(path.join(directory, filename), { force: true });
  await fs.rmdir(directory);
}
