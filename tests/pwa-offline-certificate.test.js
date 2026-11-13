import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { PDFDocument, PDFName, StandardFonts, decodePDFRawStream } from "../client/node_modules/pdf-lib/cjs/index.js";
import { offlineCertificateParagraphs, renderOfflineCertificatePdf } from "../client/src/components/medical/offlineCertificatePdf.js";

function crc32(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit += 1) value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
  }
  return (value ^ 0xffffffff) >>> 0;
}

function chunk(type, bytes) {
  const name = Buffer.from(type);
  const size = Buffer.alloc(4); size.writeUInt32BE(bytes.length);
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(Buffer.concat([name, bytes])));
  return Buffer.concat([size, name, bytes, checksum]);
}

// Cropped test ink with the same 3:1 shape produced by the real signature pad.
function signatureImage() {
  const width = 96; const height = 32;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  const pixels = Buffer.alloc((width * 4 + 1) * height);
  for (let x = 2; x < width - 2; x += 1) {
    const y = Math.round(height / 2 + Math.sin(x / 5) * 10);
    const start = y * (width * 4 + 1) + 1 + x * 4;
    pixels.set([23, 39, 35, 255], start);
  }
  return `data:image/png;base64,${Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)), chunk("IEND", Buffer.alloc(0)),
  ]).toString("base64")}`;
}

async function inspectPdf(blob) {
  assert.equal(blob.type, "application/pdf");
  const pdf = await PDFDocument.load(await blob.arrayBuffer());
  const pageContents = pdf.getPages().map((page) => {
    const streams = page.node.Contents();
    return Array.from({ length: streams.size() }, (_, index) =>
      Buffer.from(decodePDFRawStream(pdf.context.lookup(streams.get(index))).decode()).toString("latin1")).join("\n");
  });
  await assertCenteredHospitalHeader(pdf, pageContents);
  const content = pageContents.join("\n");
  const text = Array.from(content.matchAll(/<([A-F\d]+)>\s*Tj/giu), (match) => Buffer.from(match[1], "hex").toString("latin1")).join("\n");
  return { pdf, content, text };
}

async function assertCenteredHospitalHeader(pdf, pageContents) {
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const lines = [
    ["BALAYAN BAYVIEW HOSPITAL AND MEDICAL CENTER", bold, 11.5],
    ["Brgy. Langgangan, Balayan, Batangas, Philippines", regular, 10],
    ["Email: balayanbayviewhospital@yahoo.com", regular, 10],
    ["Tel. No.: (043) 407-3508", regular, 10],
  ];
  for (const [index, content] of pageContents.entries()) {
    const runs = [...content.matchAll(/<([A-F\d]+)>\s*Tj/giu)].map(match => ({
      offset: match.index, text: Buffer.from(match[1], "hex").toString("latin1"),
    }));
    const pageCenter = pdf.getPage(index).getWidth() / 2;
    for (const [text, font, size] of lines) {
      const run = runs.find(item => item.text === text);
      assert.ok(run, `offline page ${index + 1}: hospital header line must be present: ${text}`);
      const position = [...content.slice(0, run.offset).matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/gu)].at(-1);
      assert.ok(position, `offline page ${index + 1}: header line has a PDF text position`);
      // PDF-lib emits one Tj string without pair-kerning adjustments; measure
      // the glyph advances individually to check the actual printed bounds.
      const printedWidth = Array.from(text).reduce((sum, character) => sum + font.widthOfTextAtSize(character, size), 0);
      const center = Number(position[1]) + printedWidth / 2;
      assert.ok(Math.abs(center - pageCenter) < 0.5,
        `offline page ${index + 1}: ${text} must be centered on the full page; actual ${center.toFixed(2)}pt, expected ${pageCenter.toFixed(2)}pt`);
    }
  }
}

const context = {
  patientId: "patient-id", patientName: "Test Patient", doctorName: "Test Doctor",
  dateOfBirth: "1995-06-15", patientAddress: "Brgy. Test, Balayan, Batangas", consultationDate: "2025-12-31", purpose: "Employment",
  licenseNumber: "0123456", specialization: "Internal Medicine", subSpecialization: "Gastroenterology",
};
const draft = { template: "PATIENT_SCOPE_V1", statement: "The patient was examined and advised to rest.", recommendations: "Return if symptoms persist.", issueDate: "2026-01-01", validUntil: "", signature: [] };
const signature = { dataUrl: signatureImage() };
const paragraphs = offlineCertificateParagraphs(context, draft);
assert.match(paragraphs[0], /Test Patient, 30 years old.*Brgy\. Test, Balayan, Batangas.*December 31, 2025/u);
assert.equal(paragraphs[1], draft.statement);

const preview = await inspectPdf(await renderOfflineCertificatePdf({ context, draft, signature, preview: true }));
assert.equal(preview.pdf.getPageCount(), 1);
assert.match(preview.text, /OFFLINE DRAFT - NOT FOR USE/u);
assert.match(preview.text, /MEDICAL CERTIFICATE/u);
assert.match(preview.text, /DATE ISSUED\nJanuary 1, 2026/u);
assert.match(preview.text, /To Whom It May Concern:/u);
assert.match(preview.text, /Test Patient/u);
assert.match(preview.text, /Test Doctor, MD/u);
assert.equal(preview.pdf.getPage(0).node.Resources().lookup(PDFName.of("XObject")).keys().length, 0, "Draft previews must not carry the saved signature");

const finished = await inspectPdf(await renderOfflineCertificatePdf({ context, draft, signature, certificateNumber: "LOCAL-12345678-ABCD", preview: false }));
assert.equal(finished.pdf.getPageCount(), 1);
assert.match(finished.text, /LOCAL-12345678-ABCD/u);
assert.match(finished.text, /Test Doctor, MD/u);
assert.match(finished.text, /OFFLINE COPY - PENDING SYNC/u);
assert.match(finished.text, /FINDINGS AND DIAGNOSIS\nThe patient was examined/u);
assert.match(finished.text.replace(/\s+/gu, " "), /upon the request of Test Patient for Employment, except for medico-legal purposes/u);
assert.match(finished.text, /BBHMC/u, "The hospital watermark is retained on the working copy");
assert.match(finished.text, /REMARKS AND RECOMMENDATIONS\nReturn if symptoms persist/u);
assert.match(finished.text.replace(/\s+/gu, " "), /Online verification and release are unavailable/u);
assert.doesNotMatch(finished.text, /https?:\/\/|verified: true/iu);
assert.equal(finished.pdf.getPage(0).node.Resources().lookup(PDFName.of("XObject")).keys().length, 1, "Local copy contains its signature, without a verification QR");
assert.match(finished.content, /255 0 0 85 0 0 cm/u, "The cropped signature must occupy a readable 255-point area");

const long = await inspectPdf(await renderOfflineCertificatePdf({ context, draft: { ...draft, statement: "A".repeat(2000), recommendations: "Advice. ".repeat(120) }, signature, certificateNumber: "LOCAL-12345678-ABCD", preview: false }));
assert.ok(long.pdf.getPageCount() >= 2, "Long valid remarks should flow across pages");
assert.equal((long.text.match(/A{5,}/gu) ?? []).reduce((length, line) => length + line.length, 0), 2000);
assert.equal((long.text.match(/Advice\./gu) ?? []).length, 120);
assert.equal((long.text.match(/OFFLINE COPY - Verification and release pending/gu) ?? []).length, long.pdf.getPageCount(), "Every page must identify its pending status");

await assert.rejects(renderOfflineCertificatePdf({ context, draft, preview: false, certificateNumber: "MC-EXISTING", signature }), /device reference/u);
await assert.rejects(renderOfflineCertificatePdf({ context, draft, preview: false, certificateNumber: "LOCAL-12345678-ABCD" }), /saved signature/u);
await assert.rejects(renderOfflineCertificatePdf({ context: { ...context, licenseNumber: "" }, draft, signature, preview: false, certificateNumber: "LOCAL-12345678-ABCD" }), /license number/u);
await assert.rejects(renderOfflineCertificatePdf({ context, draft: { ...draft, validUntil: "2025-12-31" } }), /before the issue date/u);
await assert.rejects(renderOfflineCertificatePdf({ context, draft: { ...draft, issueDate: "2026-02-30" } }), /date is invalid/u);
await assert.rejects(renderOfflineCertificatePdf({ context, draft: null }), /certificate details/u);
await assert.rejects(renderOfflineCertificatePdf({ context, draft, signature: { dataUrl: "https://example.test/signature.png" } }), /saved signature is invalid/u);
process.stdout.write("Offline certificate PDF validation, pagination, signature sizing, and pending-verification tests passed.\n");
