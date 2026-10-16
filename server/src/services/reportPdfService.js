import { createWriteStream } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";

/* Renders an operations report as a printable PDF.
 *
 * The caller owns the data: buildReport() in staffOperationsService.js already
 * produces the { headers, rows } shape that toCsv() consumes, and this module
 * takes the same pair so the two formats can never disagree about columns.
 *
 * Every page carries the hospital lockup and the report's identity at the top,
 * and the name of the staff member who generated it at the bottom. Report pages
 * get separated once they are printed, so a loose page still has to say which
 * hospital it came from and who produced it.
 */

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));

/* The lockup is a flattened PNG rather than the client's .webp: PDF embeds PNG
   and JPEG only. It is cropped to the artwork's ink bounds and downscaled, so
   it is embedded at roughly the size it is drawn. */
const LOGO_PATH = path.join(
  currentDirectory,
  "..",
  "assets",
  "brand",
  "logo-lockup.png",
);

const PAGE_MARGIN = 36;
const LOGO_WIDTH = 150;
const HEADER_HEIGHT = 86;
const FOOTER_HEIGHT = 28;
const ROW_PADDING = 6;
const MIN_COLUMN_WIDTH = 46;

/* The client renders a report type as type.replaceAll("_", " "), which gives
   "PATIENT VISITS". That is a label, not the title of a printed document. */
const REPORT_TITLES = {
  APPOINTMENTS: "Appointments Report",
  QUEUE: "Queue Report",
  PAYMENTS: "Payments Report",
  DOCTOR_SCHEDULES: "Doctor Schedules Report",
  PATIENT_VISITS: "Completed Patient Visits Report",
};

/* Relative column weights. Anything unnamed gets 1. Diagnosis is up to 1000
   characters and wraps rather than truncating, so it takes the widest share. */
const COLUMN_WEIGHTS = {
  diagnosis: 3.4,
  patient: 1.5,
  doctor: 1.5,
  date: 0.9,
  time: 0.9,
  number: 0.7,
};

function reportTitle(type) {
  return REPORT_TITLES[type] ?? `${type.replaceAll("_", " ")} Report`;
}

/* Both bounds are optional in createReportSchema, so an unfiltered report must
   say so rather than printing an empty range a reader cannot interpret. */
function dateRangeText(dateFrom, dateTo) {
  if (dateFrom && dateTo) return `${dateFrom} to ${dateTo}`;
  if (dateFrom) return `From ${dateFrom}`;
  if (dateTo) return `Up to ${dateTo}`;
  return "All dates";
}

function columnWidths(headers, available) {
  const weights = headers.map(
    (header) => COLUMN_WEIGHTS[header.key] ?? 1,
  );
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) =>
    Math.max(MIN_COLUMN_WIDTH, (weight / total) * available),
  );
}

function cellText(value) {
  if (value === null || value === undefined) return "";
  return String(value);
}

export async function renderReportPdf({
  type,
  headers,
  rows,
  dateFrom,
  dateTo,
  generatedBy,
  storagePath,
}) {
  const title = reportTitle(type);
  const author = generatedBy.position
    ? `${generatedBy.name} - ${generatedBy.position}`
    : generatedBy.name;

  /* bufferPages keeps every page open until flushPages(), which is what makes
     "Page 1 of 4" possible: the total is unknown while the rows are still being
     drawn. Without it the footer can only ever say "Page 1". */
  const doc = new PDFDocument({
    size: "A4",
    layout: "landscape",
    bufferPages: true,
    margins: {
      top: PAGE_MARGIN,
      bottom: PAGE_MARGIN,
      left: PAGE_MARGIN,
      right: PAGE_MARGIN,
    },
    /* The author is in the document properties as well as the printed footer,
       so a reader can see who produced a file without printing it. Page text is
       written as glyph ids, which these fields are not, so this is also the
       only part of the attribution an automated check can read back. */
    info: { Title: title, Author: author, Creator: "e-OPD" },
  });

  const stream = createWriteStream(storagePath);
  const written = new Promise((resolve, reject) => {
    /* Resolving on doc.end() would report success while the stream is still
       flushing, and the caller would mark a truncated file READY. */
    stream.on("finish", resolve);
    stream.on("error", reject);
    doc.on("error", reject);
  });
  doc.pipe(stream);

  const contentWidth = doc.page.width - PAGE_MARGIN * 2;
  const widths = columnWidths(headers, contentWidth);
  const range = dateRangeText(dateFrom, dateTo);
  const generatedOn = new Date().toLocaleString("en-PH", {
    dateStyle: "long",
    timeStyle: "short",
  });

  /* The band above the bottom margin belongs to the footer, so a tall wrapped
     row can never run underneath it. */
  const rowLimit = doc.page.height - PAGE_MARGIN - FOOTER_HEIGHT;

  function drawLetterhead() {
    const top = PAGE_MARGIN;
    try {
      doc.image(LOGO_PATH, PAGE_MARGIN, top, { width: LOGO_WIDTH });
    } catch {
      /* A missing or unreadable asset must not cost the hospital its report;
         the text identity below still names the document. */
    }
    const textLeft = PAGE_MARGIN + LOGO_WIDTH + 18;
    doc
      .font("Helvetica-Bold")
      .fontSize(15)
      .fillColor("#111111")
      .text(title, textLeft, top + 4, { width: contentWidth - LOGO_WIDTH - 18 });
    doc
      .font("Helvetica")
      .fontSize(9.5)
      .fillColor("#444444")
      .text(`Period covered: ${range}`, textLeft, top + 26)
      .text(`Generated: ${generatedOn}`, textLeft, top + 40);

    doc
      .moveTo(PAGE_MARGIN, top + HEADER_HEIGHT - 10)
      .lineTo(doc.page.width - PAGE_MARGIN, top + HEADER_HEIGHT - 10)
      .lineWidth(1)
      .strokeColor("#CCCCCC")
      .stroke();
  }

  function drawColumnHeader(y) {
    doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#111111");
    let x = PAGE_MARGIN;
    let tallest = 0;
    headers.forEach((header, index) => {
      const width = widths[index] - ROW_PADDING;
      /* A money column is read by comparing the last digits, so it and its
         label sit against the right edge of their track. */
      doc.text(header.label, x, y, { width, align: header.align ?? "left" });
      tallest = Math.max(tallest, doc.heightOfString(header.label, { width }));
      x += widths[index];
    });
    const bottom = y + tallest + 4;
    doc
      .moveTo(PAGE_MARGIN, bottom)
      .lineTo(doc.page.width - PAGE_MARGIN, bottom)
      .lineWidth(0.75)
      .strokeColor("#999999")
      .stroke();
    return bottom + 5;
  }

  drawLetterhead();
  let y = drawColumnHeader(PAGE_MARGIN + HEADER_HEIGHT);

  if (rows.length === 0) {
    doc
      .font("Helvetica-Oblique")
      .fontSize(10)
      .fillColor("#666666")
      .text("No records matched this report.", PAGE_MARGIN, y + 6);
  }

  doc.font("Helvetica").fontSize(8.5).fillColor("#222222");
  for (const row of rows) {
    const cells = headers.map((header, index) => ({
      text: cellText(row[header.key]),
      width: widths[index] - ROW_PADDING,
      align: header.align ?? "left",
    }));
    const height = cells.reduce(
      (tallest, cell) =>
        Math.max(tallest, doc.heightOfString(cell.text, { width: cell.width })),
      0,
    );

    /* A row is never split across pages: if it does not fit whole, it starts
       the next one, which is also where the column header is repeated. */
    if (y + height > rowLimit) {
      doc.addPage();
      drawLetterhead();
      y = drawColumnHeader(PAGE_MARGIN + HEADER_HEIGHT);
      doc.font("Helvetica").fontSize(8.5).fillColor("#222222");
    }

    let x = PAGE_MARGIN;
    cells.forEach((cell, index) => {
      doc.text(cell.text, x, y, { width: cell.width, align: cell.align });
      x += widths[index];
    });
    y += height + ROW_PADDING;
  }

  /* Second pass. Every page exists now, so the total is known and each page can
     carry both the author and its own number. */
  const pages = doc.bufferedPageRange();
  const footer = `Generated by: ${author}`;
  for (let index = 0; index < pages.count; index += 1) {
    doc.switchToPage(pages.start + index);
    const footerY = doc.page.height - PAGE_MARGIN - 12;
    doc
      .moveTo(PAGE_MARGIN, footerY - 6)
      .lineTo(doc.page.width - PAGE_MARGIN, footerY - 6)
      .lineWidth(0.75)
      .strokeColor("#CCCCCC")
      .stroke();
    doc.font("Helvetica").fontSize(8.5).fillColor("#444444");
    doc.text(footer, PAGE_MARGIN, footerY, {
      width: contentWidth * 0.7,
      lineBreak: false,
    });
    doc.text(`Page ${index + 1} of ${pages.count}`, PAGE_MARGIN, footerY, {
      width: contentWidth,
      align: "right",
      lineBreak: false,
    });
  }

  doc.flushPages();
  doc.end();
  await written;
}
