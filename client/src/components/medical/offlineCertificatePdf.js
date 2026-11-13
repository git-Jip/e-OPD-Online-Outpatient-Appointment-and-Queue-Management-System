import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import { formatDoctorName } from "../../../../shared/doctorName.js";
import { predefinedCertificateIntroduction, predefinedCertificateRequest } from "../../../../shared/certificatePatient.js";
import { formatCertificateRestClause } from "../../../../shared/certificateRestPeriod.js";
import { certificateDraftError } from "./medicalCertificateUtils.js";

const PAGE = [595.28, 841.89];
const MARGIN = 48;
const WIDTH = PAGE[0] - MARGIN * 2;
const CONTENT_TOP = 642;
const CONTENT_BOTTOM = 95;
const INK = rgb(0.09, 0.15, 0.13);
const MUTED = rgb(0.34, 0.39, 0.37);
const RULE = rgb(0.84, 0.88, 0.85);
const IMAGE_PATTERN = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/u;

function plainText(value) {
  return String(value ?? "").replace(/\r\n?/gu, "\n")
    // eslint-disable-next-line no-control-regex -- Preserve visible text, tabs, and line breaks only.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu, "");
}

function dateText(value) {
  const text = String(value ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(text)) throw new Error("The certificate date is invalid.");
  const date = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) throw new Error("The certificate date is invalid.");
  return date.toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

export function offlineCertificateParagraphs(context, draft) {
  return [
    plainText(predefinedCertificateIntroduction({ ...context, issueDate: draft.issueDate })),
    plainText(draft.statement),
    plainText(draft.recommendations),
  ];
}

// This reads the bundled, precached logo; it never contacts a third-party host.
export async function loadOfflineCertificateLogo() {
  if (typeof document === "undefined" || typeof Image === "undefined") return null;
  try {
    const image = new Image();
    image.src = new URL("../../assets/brand/logo-full.webp", import.meta.url).href;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(image, 0, 0);
    return canvas.toDataURL("image/png");
  } catch { return null; }
}

/** A local working copy is deliberately distinct from a server-issued certificate. */
export async function renderOfflineCertificatePdf({ context, draft, signature = null, certificateNumber = "", preview = true, logoDataUrl = null }) {
  if (!context?.patientId || !context.patientName?.trim() || !context.doctorName?.trim()) {
    throw new Error("Select a patient saved on this device before preparing a certificate.");
  }
  if (!draft || typeof draft.statement !== "string" || typeof draft.recommendations !== "string") {
    throw new Error("Enter the certificate details before preparing a copy.");
  }
  const validation = certificateDraftError(draft);
  if (validation) throw new Error(validation);
  const issueDate = dateText(draft.issueDate);
  if (!preview && (!context.licenseNumber?.trim() || !context.specialization?.trim() || !signature?.dataUrl)) {
    throw new Error("Your license number, specialization, and saved signature are required.");
  }
  if (!preview && !/^LOCAL-[A-Z0-9-]{8,}$/iu.test(certificateNumber)) {
    throw new Error("An offline certificate needs its device reference before printing.");
  }
  if (signature?.dataUrl && (signature.dataUrl.length > 3 * 1024 * 1024 || !IMAGE_PATTERN.test(signature.dataUrl))) {
    throw new Error("The saved signature is invalid. Draw and save it again.");
  }

  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const title = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const supported = new Set(regular.getCharacterSet());
  const number = preview ? "DRAFT - OFFLINE PREVIEW" : plainText(certificateNumber);
  pdf.setTitle(preview ? "Medical Certificate - Offline Draft" : `Medical Certificate - ${number}`);
  pdf.setCreator("e-OPD - Offline working copy");
  pdf.setSubject("Pending sync. Online verification and release are not yet available.");
  const logo = logoDataUrl && IMAGE_PATTERN.test(logoDataUrl) && logoDataUrl.length <= 3 * 1024 * 1024
    ? await (logoDataUrl.startsWith("data:image/jpeg;") ? pdf.embedJpg(logoDataUrl) : pdf.embedPng(logoDataUrl)) : null;
  let page;
  let y;
  let canvas;

  function textCanvas(size, weight = false) {
    if (typeof document === "undefined") throw new Error("This text needs the browser to prepare a printable certificate.");
    canvas ||= document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The printable certificate could not be prepared.");
    context.font = `${weight ? "bold " : ""}${size * 3}px sans-serif`;
    return context;
  }
  const basicText = (text) => Array.from(text).every((character) => supported.has(character.codePointAt(0)));
  function measure(text, size, weight = false) {
    return basicText(text) ? (weight ? bold : regular).widthOfTextAtSize(text, size)
      : textCanvas(size, weight).measureText(text).width / 3;
  }
  async function draw(text, x, top, size = 11, weight = false, color = INK) {
    if (basicText(text)) {
      page.drawText(text, { x, y: top, size, font: weight ? bold : regular, color });
      return;
    }
    // Browser canvas preserves names/remarks outside the built-in PDF font's
    // alphabet. It paints plain text only, never HTML or a remote font.
    const width = Math.max(1, Math.ceil(measure(text, size, weight) * 3));
    canvas.width = width; canvas.height = Math.ceil(size * 4.5);
    const context = textCanvas(size, weight);
    context.fillStyle = `rgb(${Math.round(color.red * 255)},${Math.round(color.green * 255)},${Math.round(color.blue * 255)})`;
    context.textBaseline = "top"; context.fillText(text, 0, 0);
    const image = await pdf.embedPng(canvas.toDataURL("image/png"));
    page.drawImage(image, { x, y: top - size * 0.3, width: width / 3, height: canvas.height / 3 });
  }
  function newPage() {
    page = pdf.addPage(PAGE);
    for (let top = 100; top < PAGE[1]; top += 150) {
      for (let left = -80; left < PAGE[0]; left += 240) {
        page.drawText("BBHMC", { x: left, y: top, size: 46, font: bold, color: INK, opacity: 0.05, rotate: degrees(35) });
      }
    }
    if (logo) {
      const dimensions = logo.scaleToFit(90, 54);
      page.drawImage(logo, { x: MARGIN, y: PAGE[1] - 45 - dimensions.height, ...dimensions });
    }
    const headingX = MARGIN;
    const headingWidth = WIDTH;
    const centered = (text, top, size, font = regular) => {
      // drawText emits one unkerned text run; measure its actual glyph advances.
      const textWidth = Array.from(text).reduce((sum, character) => sum + font.widthOfTextAtSize(character, size), 0);
      page.drawText(text, { x: headingX + (headingWidth - textWidth) / 2, y: top, size, font, color: INK });
    };
    centered("BALAYAN BAYVIEW HOSPITAL AND MEDICAL CENTER", 785, 11.5, bold);
    centered("Brgy. Langgangan, Balayan, Batangas, Philippines", 767, 10);
    centered("Email: balayanbayviewhospital@yahoo.com", 751, 10);
    centered("Tel. No.: (043) 407-3508", 735, 10);
    const heading = "MEDICAL CERTIFICATE";
    page.drawText(heading, {
      x: (PAGE[0] - title.widthOfTextAtSize(heading, 24)) / 2, y: 691, size: 24, font: title, color: INK,
    });
    page.drawLine({ start: { x: MARGIN, y: 676 }, end: { x: PAGE[0] - MARGIN, y: 676 }, color: INK, thickness: 1 });
    const status = preview ? "OFFLINE DRAFT - NOT FOR USE" : "OFFLINE COPY - PENDING SYNC";
    page.drawText(status, { x: (PAGE[0] - bold.widthOfTextAtSize(status, 9)) / 2, y: 655, size: 9, font: bold, color: MUTED });
    y = CONTENT_TOP;
  }
  function ensureSpace(height) { if (y - height < CONTENT_BOTTOM) newPage(); }
  function wrap(value, size, weight, width) {
    const lines = [];
    for (const raw of plainText(value).split("\n")) {
      let line = "";
      const words = raw.replace(/\t/gu, "    ").split(/ +/u);
      for (const word of words) {
        const next = line ? `${line} ${word}` : word;
        if (measure(next, size, weight) <= width) { line = next; continue; }
        if (line) { lines.push(line); line = ""; }
        for (const character of word) {
          if (line && measure(line + character, size, weight) > width) {
            lines.push(line);
            line = "";
          }
          line += character;
        }
      }
      lines.push(line);
    }
    return lines;
  }
  async function paragraph(value, { x = MARGIN, width = WIDTH, size = 11, weight = false, color = INK, gap = 14 } = {}) {
    for (const line of wrap(value, size, weight, width)) {
      ensureSpace(size + 5);
      await draw(line, x, y, size, weight, color);
      y -= size + 5;
    }
    y -= gap;
  }
  async function section(label, value, { ruled = false } = {}) {
    if (!value) return;
    ensureSpace(48);
    const heading = label.toUpperCase();
    await draw(heading, MARGIN, y, 9, true, MUTED);
    if (ruled) {
      const start = MARGIN + measure(heading, 9, true) + 9;
      page.drawLine({ start: { x: start, y: y + 2 }, end: { x: PAGE[0] - MARGIN, y: y + 2 }, color: RULE, thickness: 0.8 });
    }
    y -= 17;
    await paragraph(value);
  }

  newPage();
  const rightEdge = PAGE[0] - MARGIN;
  const dateLabel = "DATE ISSUED";
  await draw(dateLabel, rightEdge - measure(dateLabel, 9, true), y, 9, true, MUTED);
  await draw(issueDate, rightEdge - measure(issueDate, 11), y - 17);
  await paragraph("DEVICE REFERENCE", { size: 9, weight: true, color: MUTED, gap: 3 });
  await paragraph(number, { width: WIDTH - 160, gap: 19 });
  const paragraphs = offlineCertificateParagraphs(context, draft);
  await paragraph("To Whom It May Concern:", { gap: 9 });
  await paragraph(paragraphs[0]);
  await section("Findings and diagnosis", paragraphs[1], { ruled: true });
  if (draft.restPeriod) {
    const rest = formatCertificateRestClause(draft.restPeriod).replace(/^, who is /u, "The patient is ");
    await paragraph(`${rest}.`);
  }
  await section("Remarks and recommendations", paragraphs[2], { ruled: true });
  await paragraph(plainText(predefinedCertificateRequest(context)));
  if (draft.validUntil) await section("Valid until", dateText(draft.validUntil));
  const signatureWidth = 255;
  const signatureX = rightEdge - signatureWidth;
  const license = `PRC License No. ${plainText(context.licenseNumber)}`;
  const identityHeight = wrap(formatDoctorName(context.doctorName), 11, true, signatureWidth).length * 16 + 2 +
    wrap(license, 9, false, signatureWidth).length * 14 + 4;
  const signatureBlockHeight = Math.min(114 + identityHeight, CONTENT_TOP - CONTENT_BOTTOM - 5);
  ensureSpace(signatureBlockHeight + 5);
  y = Math.min(y - 5, CONTENT_BOTTOM + signatureBlockHeight);
  if (signature?.dataUrl && !preview) {
    const image = IMAGE_PATTERN.exec(signature.dataUrl)[1] === "jpeg"
      ? await pdf.embedJpg(signature.dataUrl) : await pdf.embedPng(signature.dataUrl);
    const dimensions = image.scaleToFit(signatureWidth, 86);
    page.drawImage(image, { x: signatureX + (signatureWidth - dimensions.width) / 2, y: y - 86, ...dimensions });
  }
  y -= 95;
  page.drawLine({ start: { x: signatureX, y }, end: { x: rightEdge, y }, thickness: 0.7, color: RULE });
  y -= 19;
  await paragraph(formatDoctorName(context.doctorName), { x: signatureX, width: signatureWidth, weight: true, gap: 2 });
  await paragraph(license, { x: signatureX, width: signatureWidth, size: 9, color: MUTED, gap: 4 });

  const noticeWidth = signatureX - MARGIN - 28;
  const notice = "Online verification and release are unavailable until this certificate is synced. Payment and delivery checks still apply.";
  const noticeLines = wrap(notice, 9, false, noticeWidth - 20);
  const noticeHeight = noticeLines.length * 13 + 17;
  page.drawRectangle({ x: MARGIN, y: CONTENT_BOTTOM, width: noticeWidth, height: noticeHeight, borderColor: RULE, borderWidth: 0.8 });
  for (const [index, line] of noticeLines.entries()) {
    await draw(line, MARGIN + 10, CONTENT_BOTTOM + noticeHeight - 16 - index * 13, 9, false, MUTED);
  }
  const pages = pdf.getPages();
  for (let index = 0; index < pages.length; index += 1) {
    pages[index].drawLine({ start: { x: MARGIN, y: 57 }, end: { x: PAGE[0] - MARGIN, y: 57 }, color: RULE, thickness: 0.7 });
    pages[index].drawText("OFFLINE COPY - Verification and release pending", { x: MARGIN, y: 40, size: 8, font: regular, color: MUTED });
    pages[index].drawText(`${index + 1} / ${pages.length}`, { x: PAGE[0] - MARGIN - 32, y: 40, size: 8, font: regular, color: MUTED });
  }
  return new Blob([await pdf.save()], { type: "application/pdf" });
}
