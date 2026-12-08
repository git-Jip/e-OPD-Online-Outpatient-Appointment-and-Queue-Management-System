import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { loadOfflineCertificateLogo } from "../components/medical/offlineCertificatePdf.js";

const margin = 40;
const bottom = 62;
const ink = rgb(0.07, 0.07, 0.07);
const rule = rgb(0.78, 0.78, 0.78);
const clean = value => String(value ?? "Not recorded").replace(/\r\n?/gu, "\n").replace(/\t/gu, "    ")
  // eslint-disable-next-line no-control-regex -- Strip non-printing controls only.
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu, "");

export async function renderPatientDocumentPdf(model) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const supported = new Set(regular.getCharacterSet());
  const logoData = await loadOfflineCertificateLogo();
  if (!logoData) throw new Error("The hospital letterhead could not be loaded. Refresh and try again.");
  const logo = await pdf.embedPng(logoData);
  const size = model.landscape ? [841.89, 595.28] : [595.28, 841.89];
  const width = size[0] - margin * 2;
  const generated = new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", dateStyle: "long", timeStyle: "short" }).format(new Date());
  pdf.setTitle(model.title);
  pdf.setCreator("e-OPD");
  let page, y;
  let canvas;

  function textContext(fontSize, weight) {
    canvas ??= document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The PDF could not be prepared in this browser.");
    context.font = `${weight ? "bold " : ""}${fontSize}px Arial, sans-serif`;
    return context;
  }
  const encodable = text => Array.from(text).every(character => supported.has(character.codePointAt(0)));
  const measure = (text, fontSize, weight) => encodable(text)
    ? (weight ? bold : regular).widthOfTextAtSize(text, fontSize) : textContext(fontSize, weight).measureText(text).width;
  function wrap(value, maxWidth, fontSize, weight = false) {
    const lines = [];
    for (const paragraph of clean(value).split("\n")) {
      let line = "";
      for (const word of paragraph.split(/(?<=\s)/u)) {
        if (line && measure(line + word, fontSize, weight) > maxWidth) { lines.push(line.trimEnd()); line = ""; }
        for (const character of Array.from(word)) {
          if (line && measure(line + character, fontSize, weight) > maxWidth) { lines.push(line.trimEnd()); line = ""; }
          line += character;
        }
      }
      lines.push(line.trimEnd());
    }
    return lines;
  }
  async function draw(text, x, atY, fontSize = 10, weight = false) {
    if (!text) return;
    if (encodable(text)) page.drawText(text, { x, y: atY, size: fontSize, font: weight ? bold : regular, color: ink });
    else {
      // Preserve names outside WinAnsi (including combining accents and CJK)
      // with the browser's font fallback instead of replacing characters.
      const textWidth = measure(text, fontSize, weight);
      canvas.width = Math.ceil((textWidth + 4) * 3); canvas.height = Math.ceil(fontSize * 1.8 * 3);
      const context = textContext(fontSize * 3, weight);
      context.fillStyle = "#111"; context.textBaseline = "alphabetic";
      context.fillText(text, 0, fontSize * 1.3 * 3);
      const image = await pdf.embedPng(canvas.toDataURL("image/png"));
      page.drawImage(image, { x, y: atY - fontSize * 0.5, width: canvas.width / 3, height: canvas.height / 3 });
    }
  }
  async function newPage(headers = null, widths = null) {
    page = pdf.addPage(size);
    const logoSize = logo.scaleToFit(110, 58);
    page.drawImage(logo, { x: margin, y: size[1] - margin - logoSize.height, ...logoSize });
    const textX = margin + 132;
    await draw("OUTPATIENT DEPARTMENT", textX, size[1] - margin - 9, 8);
    await draw(model.title, textX, size[1] - margin - 34, 19, true);
    let subtitleY = size[1] - margin - 52;
    for (const line of wrap(model.subtitle, width - 132, 9)) { await draw(line, textX, subtitleY, 9); subtitleY -= 13; }
    y = Math.min(subtitleY - 12, size[1] - margin - 82);
    page.drawLine({ start: { x: margin, y }, end: { x: size[0] - margin, y }, thickness: 0.8, color: ink });
    y -= 17;
    await draw(`Prepared: ${generated} (Philippine time)`, margin, y, 8);
    y -= 25;
    if (headers) await tableRow(headers.map((header, index) => wrap(header, widths[index] - 14, 8, true)), widths, 8, true);
  }
  async function tableRow(cells, widths, fontSize = 9, weight = false) {
    const lines = Math.max(1, ...cells.map(cell => cell.length));
    const height = lines * (fontSize + 4) + 16;
    let x = margin;
    for (const [index, cell] of cells.entries()) {
      for (const [lineIndex, line] of cell.entries()) await draw(line, x + 7, y - 10 - fontSize - lineIndex * (fontSize + 4), fontSize, weight);
      x += widths[index];
    }
    y -= height;
    page.drawLine({ start: { x: margin, y }, end: { x: size[0] - margin, y }, color: rule, thickness: 0.5 });
  }
  async function sectionHeading(section, continued = false) {
    const title = `${section.title}${continued ? " (continued)" : ""}`;
    const titleLines = wrap(title, width, 12, true);
    const subtitleLines = section.subtitle ? wrap(section.subtitle, width, 9, true) : [];
    const [firstLabel, firstValue] = section.rows[0] ?? ["", ""];
    const firstRowHeight = Math.max(wrap(firstLabel, width * 0.42 - 14, 10).length,
      wrap(firstValue || "Not recorded", width * 0.58 - 14, 10, true).length) * 14 + 16;
    if (y - titleLines.length * 17 - subtitleLines.length * 14 - firstRowHeight < bottom) await newPage();
    for (const line of titleLines) { await draw(line, margin, y, 12, true); y -= 17; }
    for (const line of subtitleLines) { await draw(line, margin, y, 9, true); y -= 14; }
  }
  await newPage();
  if (model.sections) for (const section of model.sections) {
    await sectionHeading(section);
    for (const [label, value] of section.rows) {
      const widths = [width * 0.42, width * 0.58];
      const cells = [wrap(label, widths[0] - 14, 10), wrap(value || "Not recorded", widths[1] - 14, 10, true)];
      const height = Math.max(...cells.map(cell => cell.length)) * 14 + 16;
      if (y - height < bottom) { await newPage(); await sectionHeading(section, true); }
      await tableRow(cells, widths, 10);
    }
    y -= 24;
  }
  else {
    const widths = [0.05, 0.29, 0.15, 0.15, 0.09, 0.27].map(fraction => fraction * width);
    await tableRow(model.table.headers.map((header, index) => wrap(header, widths[index] - 14, 8, true)), widths, 8, true);
    for (const row of model.table.rows) {
      const cells = row.map((value, index) => wrap(value || "Not recorded", widths[index] - 14, 9));
      const height = Math.max(...cells.map(cell => cell.length)) * 13 + 16;
      if (y - height < bottom) await newPage(model.table.headers, widths);
      await tableRow(cells, widths);
    }
    if (!model.table.rows.length) { await draw("No patients match these filters.", margin + 7, y - 25, 10); y -= 45; }
    if (y - 40 < bottom) await newPage();
    await draw(model.total, margin, y - 25, 11, true);
  }
  const pages = pdf.getPages();
  for (const [index, item] of pages.entries()) {
    item.drawText(`Page ${index + 1} of ${pages.length}`, { x: margin, y: 30, size: 8, font: regular, color: ink });
  }
  return pdf.save();
}
