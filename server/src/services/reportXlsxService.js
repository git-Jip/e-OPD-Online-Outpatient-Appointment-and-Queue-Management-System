import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import { reportSummary } from "./reportSummary.js";

const LOGO_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "assets",
  "brand",
  "logo-lockup.png",
);
const HEADER_ROW = 10;
const BRAND_GREEN = "FF006B4F";
const INK = "FF203831";
const MUTED_INK = "FF64746E";
const BORDER = "FFDFE7E3";
const SOFT_FILL = "FFF4F7F5";
const CURRENCY_FORMAT = '"PHP "#,##0.00;[Red]("PHP "#,##0.00)';
const REPORT_TITLES = {
  APPOINTMENTS: "Appointments Report",
  QUEUE: "Queue Report",
  PAYMENTS: "Payments Report",
  DOCTOR_SCHEDULES: "Doctor Schedules Report",
  PATIENT_VISITS: "Completed Patient Visits Report",
};
const COLUMN_WIDTHS = {
  date: 17,
  time: 23,
  patient: 40,
  doctor: 40,
  diagnosis: 68,
  due: 20,
  paid: 20,
  number: 18,
  priority: 24,
  verification: 26,
  capacity: 22,
  source: 16,
  status: 20,
  method: 18,
  day: 12,
  start: 14,
  end: 14,
  slot: 18,
  active: 12,
};

function reportTitle(type, channel) {
  if (type === "PAYMENTS" && ["CASH", "ONLINE"].includes(channel)) {
    return `${channel === "CASH" ? "Cash" : "Online"} Payments Report`;
  }
  return REPORT_TITLES[type] ?? `${type.replaceAll("_", " ")} Report`;
}

function dateRangeText(dateFrom, dateTo) {
  if (dateFrom && dateTo) return `${dateFrom} to ${dateTo}`;
  if (dateFrom) return `From ${dateFrom}`;
  if (dateTo) return `Up to ${dateTo}`;
  return "All dates";
}

function cellValue(key, value) {
  if (value === null || value === undefined) return "";
  if (["due", "paid"].includes(key) && value !== "") {
    const amount = Number(value);
    if (Number.isFinite(amount)) return amount;
  }
  if (typeof value === "number" && Number.isFinite(value)) return value;
  // A string beginning with =, +, - or @ remains an XLSX string. Never pass
  // caller-provided objects to ExcelJS, where they could become formulas/links.
  return String(value);
}

function wrappedHeight(value, width, minimum = 28, fontSize = 11) {
  const charactersPerLine = Math.max(1, (width - 4) * 11 / fontSize);
  const lines = String(value)
    .replace(/\r\n?/gu, "\n")
    .split("\n")
    .reduce((total, line) => total + Math.max(1, Math.ceil(Array.from(line).length / charactersPerLine)), 0);
  return Math.min(409.5, Math.max(minimum, lines * 15 * fontSize / 11 + 12));
}

export async function renderReportXlsx({
  type,
  channel,
  headers,
  rows,
  dateFrom,
  dateTo,
  generatedBy,
  generatedAt = new Date(),
  storagePath,
  logoPath = LOGO_PATH,
}) {
  // Read the mandatory brand asset before opening an output file. A report
  // must never be marked ready when its required letterhead is unavailable.
  const logo = await readFile(logoPath);
  const createdAt = new Date(generatedAt);
  const title = reportTitle(type, channel);
  const author = generatedBy.position
    ? `${generatedBy.name} - ${generatedBy.position}`
    : generatedBy.name;
  const createdText = new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Singapore",
    dateStyle: "long",
    timeStyle: "short",
  }).format(createdAt);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = author;
  workbook.lastModifiedBy = author;
  workbook.created = createdAt;
  workbook.modified = createdAt;
  workbook.title = title;
  workbook.subject = "e-OPD operations report";
  const sheet = workbook.addWorksheet("Report", {
    properties: { defaultRowHeight: 28 },
    views: [{ state: "frozen", ySplit: HEADER_ROW, topLeftCell: `A${HEADER_ROW + 1}`, showGridLines: false, zoomScale: 100 }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: `1:${HEADER_ROW}`,
      margins: { left: 0.3, right: 0.3, top: 0.35, bottom: 0.4, header: 0.15, footer: 0.2 },
    },
    headerFooter: { oddFooter: "&Le-OPD&COperations report&RPage &P of &N" },
  });
  sheet.columns = headers.map((header) => ({
    key: header.key,
    width: COLUMN_WIDTHS[header.key] ?? Math.max(18, header.label.length + 3),
  }));
  const lastColumn = headers.length;
  function mergedText(rowNumber, value, { title: isTitle = false, fromColumn = 1, toColumn = lastColumn, fill } = {}) {
    if (fromColumn < toColumn) sheet.mergeCells(rowNumber, fromColumn, rowNumber, toColumn);
    const cell = sheet.getCell(rowNumber, fromColumn);
    cell.value = value;
    cell.font = { name: "Calibri", size: isTitle ? 22 : 11, bold: isTitle, color: { argb: isTitle ? BRAND_GREEN : INK } };
    cell.alignment = { vertical: "middle", wrapText: true, indent: 1 };
    if (fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
    const width = sheet.columns.slice(fromColumn - 1, toColumn).reduce((sum, column) => sum + column.width, 0);
    sheet.getRow(rowNumber).height = Math.max(sheet.getRow(rowNumber).height ?? 0, wrappedHeight(value, width, isTitle ? 40 : 28, isTitle ? 22 : 11));
    return cell;
  }

  sheet.getRow(1).height = 5;
  for (let column = 1; column <= lastColumn; column += 1) {
    sheet.getCell(1, column).fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND_GREEN } };
  }
  sheet.getRow(2).height = 18;
  sheet.getRow(3).height = 24;
  sheet.getRow(4).height = 24;

  const sideBySideHeader = lastColumn >= 4;
  const logoColumns = sideBySideHeader ? 2 : lastColumn;
  const logoWidth = sheet.columns.slice(0, logoColumns).reduce((sum, column) => sum + column.width * 7 + 5, 0);
  const logoHeight = [2, 3, 4].reduce((sum, row) => sum + sheet.getRow(row).height * 4 / 3, 0);
  const imageWidth = Math.min(220, logoWidth - 24, (logoHeight - 16) * (240 / 114.5));
  const imageId = workbook.addImage({ buffer: logo, extension: "png" });
  sheet.addImage(imageId, {
    tl: { col: 0.15, row: 1.25 },
    ext: { width: imageWidth, height: imageWidth * (114.5 / 240) },
    editAs: "absolute",
  });

  if (sideBySideHeader) {
    const eyebrow = mergedText(2, "OUTPATIENT DEPARTMENT", { fromColumn: 3 });
    eyebrow.font = { name: "Calibri", size: 9, bold: true, color: { argb: MUTED_INK } };
    sheet.getRow(2).height = 18;
    sheet.mergeCells(3, 3, 4, lastColumn);
    const titleCell = sheet.getCell(3, 3);
    titleCell.value = title;
    titleCell.font = { name: "Calibri", size: 22, bold: true, color: { argb: BRAND_GREEN } };
    titleCell.alignment = { vertical: "middle", wrapText: true, indent: 1 };
    const titleWidth = sheet.columns.slice(2).reduce((sum, column) => sum + column.width, 0);
    const titleHeight = wrappedHeight(title, titleWidth, 48, 22);
    sheet.getRow(3).height = titleHeight / 2;
    sheet.getRow(4).height = titleHeight / 2;
    sheet.getRow(5).height = 10;
    const metadata = [
      ["Reporting period", dateRangeText(dateFrom, dateTo)],
      ["Created", createdText],
      ["Created by", author],
    ];
    metadata.forEach(([label, value], index) => {
      const rowNumber = index + 6;
      const labelCell = mergedText(rowNumber, label, { toColumn: 2, fill: SOFT_FILL });
      labelCell.font = { name: "Calibri", size: 10, color: { argb: MUTED_INK } };
      mergedText(rowNumber, value, { fromColumn: 3, fill: SOFT_FILL });
      sheet.getRow(rowNumber).height -= 4;
    });
  } else {
    mergedText(5, title, { title: true });
    mergedText(6, `Period covered: ${dateRangeText(dateFrom, dateTo)}`, { fill: SOFT_FILL });
    mergedText(7, `Created: ${createdText}`, { fill: SOFT_FILL });
    mergedText(8, `Created by: ${author}`, { fill: SOFT_FILL });
  }
  sheet.getRow(9).height = 12;

  const heading = sheet.getRow(HEADER_ROW);
  heading.height = 32;
  headers.forEach((header, index) => {
    const cell = heading.getCell(index + 1);
    cell.value = String(header.label);
    cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND_GREEN } };
    cell.alignment = { horizontal: header.align ?? "left", vertical: "middle", wrapText: true, indent: 1 };
  });

  rows.forEach((data, rowIndex) => {
    const row = sheet.getRow(HEADER_ROW + rowIndex + 1);
    let height = 28;
    headers.forEach((header, index) => {
      const cell = row.getCell(index + 1);
      cell.value = cellValue(header.key, data[header.key]);
      cell.font = { name: "Calibri", size: 11, color: { argb: INK } };
      cell.alignment = { horizontal: header.align ?? "left", vertical: "middle", wrapText: true, indent: 1 };
      cell.border = { bottom: { style: "hair", color: { argb: BORDER } } };
      if (rowIndex % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF7F9F8" } };
      if (["due", "paid"].includes(header.key)) cell.numFmt = CURRENCY_FORMAT;
      height = Math.max(height, wrappedHeight(cell.value, sheet.getColumn(index + 1).width));
    });
    row.height = height;
    if (height > 44) row.eachCell((cell) => { cell.alignment = { ...cell.alignment, vertical: "top" }; });
  });
  sheet.autoFilter = { from: { row: HEADER_ROW, column: 1 }, to: { row: HEADER_ROW + rows.length, column: lastColumn } };
  if (rows.length === 0) {
    mergedText(HEADER_ROW + 1, "No records matched this report.");
  }
  const summary = reportSummary(type, rows);
  const totalRowNumber = HEADER_ROW + Math.max(rows.length, 1) + 1;
  const totalRow = sheet.getRow(totalRowNumber);
  totalRow.height = 30;
  if (!summary.values && lastColumn > 1) sheet.mergeCells(totalRowNumber, 1, totalRowNumber, lastColumn);
  headers.forEach((header, index) => {
    const cell = totalRow.getCell(index + 1);
    if (summary.values) {
      cell.value = index === 0 ? summary.label : cellValue(header.key, summary.values[header.key] ?? "");
      if (["due", "paid"].includes(header.key)) cell.numFmt = CURRENCY_FORMAT;
    } else if (index === 0) {
      cell.value = summary.label;
    }
    cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: BRAND_GREEN } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: SOFT_FILL } };
    cell.border = { top: { style: "thin", color: { argb: BRAND_GREEN } } };
    cell.alignment = { horizontal: summary.values ? header.align ?? "left" : "left", vertical: "middle", indent: 1 };
  });
  sheet.pageSetup.printArea = `A1:${sheet.getColumn(lastColumn).letter}${totalRowNumber}`;

  // Await the file close, so the caller can safely mark the report ready.
  if (storagePath) await workbook.xlsx.writeFile(storagePath);
  else return workbook.xlsx.writeBuffer();
}
