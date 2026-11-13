import path from "node:path";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import sharp from "sharp";
import { formatCertificateRestClause } from "../../../shared/certificateRestPeriod.js";
import { CUSTOM_CERTIFICATE_TEMPLATE, certificateBodyError } from "../../../shared/certificateBody.js";
import { predefinedCertificateIntroduction, predefinedCertificateRequest } from "../../../shared/certificatePatient.js";
import { renderCertificateBody } from "./certificateBodyPdf.js";

const LOGO_PATH = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..", "assets", "brand", "logo-lockup.png",
);
const MARGIN = 48;
const CONTENT_TOP = 181;
const BOTTOM_MARGIN = 64;
const INK = "#172723";
const MUTED = "#56635E";
const BRAND = "#287348";
const RULE = "#D5DED8";

// Text is printed as text, never interpreted as HTML, Markdown, or PDF syntax.
function plainText(value) {
  return String(value ?? "")
    .replace(/\r\n?/gu, "\n")
    // eslint-disable-next-line no-control-regex -- Deliberately strip non-printing controls while preserving tabs and newlines.
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/gu, "");
}

function dateText(value) {
  if (!value) return "Not provided";
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new TypeError("Invalid certificate date.");
  return date.toLocaleDateString("en-PH", {
    year: "numeric", month: "long", day: "numeric", timeZone: "UTC",
  });
}

function signatureStrokes(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new TypeError("Invalid certificate signature.");
  return value.map((stroke) => {
    if (!Array.isArray(stroke)) throw new TypeError("Invalid certificate signature stroke.");
    return stroke.map((point) => {
      if (!Array.isArray(point) || point.length !== 2
        || !point.every(Number.isFinite)
        || point[0] < 0 || point[0] > 600 || point[1] < 0 || point[1] > 160) {
        throw new TypeError("Certificate signature coordinates are out of bounds.");
      }
      return point;
    });
  });
}

// Fit the handwriting, rather than the surrounding scan/canvas, into the PDF.
// Only transparent or nearly white pixels count as empty; colored backgrounds
// and uniformly blank images retain their original bounds.
async function signatureWithoutBlankMargins(source) {
  const { data, info } = await sharp(source, { limitInputPixels: 4096 * 2048, failOn: "warning" })
    .rotate().toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let left = info.width;
  let top = info.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      const offset = (y * info.width + x) * 4;
      const alpha = data[offset + 3] / 255;
      const background = 255 * (1 - alpha);
      const isBlank = data[offset] * alpha + background >= 248
        && data[offset + 1] * alpha + background >= 248
        && data[offset + 2] * alpha + background >= 248;
      if (isBlank) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left || bottom < top) return source;
  const padding = Math.max(3, Math.ceil(Math.max(right - left + 1, bottom - top + 1) * 0.025));
  const cropLeft = Math.max(0, left - padding);
  const cropTop = Math.max(0, top - padding);
  const cropRight = Math.min(info.width - 1, right + padding);
  const cropBottom = Math.min(info.height - 1, bottom + padding);
  if (cropLeft === 0 && cropTop === 0 && cropRight === info.width - 1 && cropBottom === info.height - 1) return source;
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .extract({ left: cropLeft, top: cropTop, width: cropRight - cropLeft + 1, height: cropBottom - cropTop + 1 })
    .png().toBuffer();
}

/** The caller supplies the immutable, authorized certificate snapshot. */
export async function renderMedicalCertificatePdf({
  snapshot,
  certificateNumber,
  verificationUrl,
  preview = false,
}) {
  if (!snapshot || typeof snapshot !== "object") {
    throw new TypeError("A certificate snapshot is required.");
  }
  if (!preview && (!certificateNumber || !verificationUrl)) {
    throw new TypeError("An issued certificate requires its number and verification URL.");
  }
  const customBodyTemplate = snapshot.template === CUSTOM_CERTIFICATE_TEMPLATE;
  const bodyError = customBodyTemplate ? certificateBodyError(snapshot.body) : "";
  if (bodyError) throw new TypeError(bodyError);
  const introduction = customBodyTemplate ? "" : `This medical certificate is issued for ${plainText(snapshot.patientName)}${formatCertificateRestClause(snapshot.restPeriod)}.`;
  const scopeTemplate = snapshot.template === "PATIENT_SCOPE_V1";
  const brandedTemplate = scopeTemplate || customBodyTemplate;
  const contentTop = scopeTemplate ? 194 : CONTENT_TOP;
  const strokes = signatureStrokes(snapshot.signature);
  let signatureImage;
  if (!preview && snapshot.signatureImage?.dataUrl) {
    const dataUrl = snapshot.signatureImage.dataUrl;
    if (typeof dataUrl !== "string" || dataUrl.length > 3 * 1024 * 1024
      || !/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/u.test(dataUrl)) {
      throw new TypeError("Invalid certificate signature image.");
    }
    signatureImage = await signatureWithoutBlankMargins(
      Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64"),
    );
  }
  const issuedOn = dateText(snapshot.issueDate);
  const birthDate = dateText(snapshot.dateOfBirth);
  const consultationDate = dateText(snapshot.consultationDate);
  const validUntil = snapshot.validUntil ? dateText(snapshot.validUntil) : null;
  const number = preview ? "DRAFT" : plainText(certificateNumber);
  // A preview never encodes a real verification URL, even if a caller supplies one.
  const qr = preview ? null : await QRCode.toBuffer(String(verificationUrl), {
    type: "png", width: 280, margin: 2, errorCorrectionLevel: "M",
    color: { dark: "#172723", light: "#FFFFFF" },
  });

  const doc = new PDFDocument({
    size: "A4",
    layout: "portrait",
    bufferPages: true,
    margins: { left: MARGIN, right: MARGIN, top: contentTop, bottom: BOTTOM_MARGIN },
    info: {
      Title: preview ? "Medical Certificate - Draft" : `Medical Certificate ${number}`,
      Author: plainText(snapshot.doctorName),
      Creator: "e-OPD - Balayan Bayview Hospital and Medical Center",
    },
  });
  const chunks = [];
  const completed = new Promise((resolve, reject) => {
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.once("end", () => resolve(Buffer.concat(chunks)));
    doc.once("error", reject);
  });
  const width = doc.page.width - MARGIN * 2;
  const bottom = doc.page.height - BOTTOM_MARGIN;
  const logo = doc.openImage(LOGO_PATH);

  function bodyFont() {
    doc.font("Helvetica").fontSize(11).fillColor(INK);
  }

  function drawHospitalWatermark() {
    const { width: pageWidth, height: pageHeight } = doc.page;
    doc.save();
    doc.rect(0, 0, pageWidth, pageHeight).clip();
    doc.font("Helvetica-Bold").fontSize(46).fillColor(INK).fillOpacity(0.05);
    doc.rotate(-35, { origin: [pageWidth / 2, pageHeight / 2] });
    for (let y = -pageHeight; y < pageHeight * 2; y += 150) {
      for (let x = -pageWidth; x < pageWidth * 2; x += 240) {
        // Translate each tile so text outside the page cannot add another page.
        doc.save().translate(x, y).text("BBHMC", 0, 0, { lineBreak: false }).restore();
      }
    }
    doc.restore();
  }

  function drawHeader() {
    drawHospitalWatermark();
    doc.save();
    if (preview) {
      doc.save().fillOpacity(0.07).fillColor(BRAND);
      doc.font("Helvetica-Bold").fontSize(36);
      doc.rotate(-32, { origin: [doc.page.width / 2, doc.page.height / 2] });
      doc.text("DRAFT — Not for use", 32, doc.page.height / 2 - 18, {
        width: doc.page.width - 64, align: "center", lineBreak: false,
      });
      doc.restore();
    }
    if (scopeTemplate) {
      const logoWidth = 90;
      doc.image(logo, MARGIN, 45, { width: logoWidth });
      const headingX = MARGIN;
      const headingWidth = width;
      doc.font("Helvetica-Bold").fontSize(11.5).fillColor(INK)
        .text("BALAYAN BAYVIEW HOSPITAL AND MEDICAL CENTER", headingX, 47, { width: headingWidth, align: "center" });
      doc.font("Helvetica").fontSize(10)
        .text("Brgy. Langgangan, Balayan, Batangas, Philippines", headingX, 65, { width: headingWidth, align: "center" })
        .text("Email: balayanbayviewhospital@yahoo.com", headingX, 81, { width: headingWidth, align: "center" })
        .text("Tel. No.: (043) 407-3508", headingX, 97, { width: headingWidth, align: "center" });
    } else if (brandedTemplate) {
      ["#178A91", "#13777C", "#116267", "#0C4549"].forEach((color, index) => {
        doc.rect(index * doc.page.width / 4, 0, doc.page.width / 4, 12).fill(color);
      });
      const logoWidth = Math.min(205, (57 * logo.width) / logo.height);
      doc.image(logo, MARGIN, 37, { width: logoWidth });
      doc.font("Helvetica").fontSize(8).fillColor(MUTED)
        .text("OUTPATIENT DEPARTMENT", MARGIN, 101, { width: width - 100, lineBreak: false });
    } else {
      const logoWidth = Math.min(248, (64 * logo.width) / logo.height);
      doc.image(logo, (doc.page.width - logoWidth) / 2, 31, { width: logoWidth });
    }
    if (!scopeTemplate) doc.moveTo(MARGIN, 118).lineTo(doc.page.width - MARGIN, 118)
      .strokeColor(INK).lineWidth(1).stroke();
    doc.font("Times-Bold").fontSize(24).fillColor(INK)
      .text("MEDICAL CERTIFICATE", MARGIN, 130, { width, align: "center", characterSpacing: 1.2 });
    if (scopeTemplate) doc.moveTo(MARGIN, 165).lineTo(doc.page.width - MARGIN, 165)
      .strokeColor(INK).lineWidth(1).stroke();
    if (preview) {
      doc.font("Helvetica-Bold").fontSize(9).fillColor(MUTED)
        .text("DRAFT — Not for use", MARGIN, scopeTemplate ? 174 : 157, { width, align: "center" });
    }
    doc.restore();
    bodyFont();
    doc.x = MARGIN;
    doc.y = contentTop;
  }

  const verificationWidth = 165;
  const verificationHeight = 109;
  function drawVerification(y) {
    const qrWidth = 76;
    const x = MARGIN + (verificationWidth - qrWidth) / 2;
    doc.rect(MARGIN, y, verificationWidth, verificationHeight)
      .strokeColor(RULE).lineWidth(0.8).stroke();
    if (qr) {
      doc.image(qr, x, y + 7, { width: qrWidth, height: qrWidth, link: String(verificationUrl) });
    } else {
      doc.rect(x + 4, y + 11, qrWidth - 8, qrWidth - 8)
        .strokeColor(RULE).lineWidth(0.8).stroke();
      doc.font("Helvetica").fontSize(8).fillColor(MUTED)
        .text("Verification QR\navailable when issued", x + 8, y + 26, {
          width: qrWidth - 16, align: "center", lineGap: 2,
        });
    }
    doc.font("Helvetica").fontSize(8).fillColor(MUTED)
      .text("Verify this certificate", MARGIN, y + 88, { width: verificationWidth, align: "center" });
  }

  // PDFKit flows long text within these margins; every automatically added page
  // gets the same letterhead without consuming or truncating the remaining text.
  doc.on("pageAdded", drawHeader);
  drawHeader();

  function ensureSpace(height) {
    if (doc.y + height > bottom && doc.y > contentTop) doc.addPage();
  }

  function section(label, text, { gap = 15, bulleted = false } = {}) {
    const value = plainText(text);
    if (!value) return;
    const items = bulleted ? value.split("\n")
      .map((line) => line.trim().replace(/^(?:•\s*|[-*–—](?:\s+|$))/u, "").trim())
      .filter(Boolean) : null;
    if (items?.length === 0) return;

    bodyFont();
    const labelHeight = doc.heightOfString(label, { width });
    const lineHeight = doc.currentLineHeight(true) + 3;
    ensureSpace(labelHeight + lineHeight + 14);
    const heading = label.toUpperCase();
    const headingTop = doc.y;
    doc.font("Helvetica-Bold").fontSize(9).fillColor(MUTED);
    const ruleStart = MARGIN + doc.widthOfString(heading) + 10;
    doc.text(heading, MARGIN, headingTop, { width });
    doc.moveTo(ruleStart, headingTop + 7).lineTo(doc.page.width - MARGIN, headingTop + 7)
      .strokeColor(RULE).lineWidth(0.7).stroke();
    doc.y += 5;
    bodyFont();
    if (items) {
      const indent = 14;
      for (const item of items) {
        ensureSpace(lineHeight);
        const top = doc.y;
        doc.text("•", MARGIN, top, { lineBreak: false });
        doc.text(item, MARGIN + indent, top, { width: width - indent, lineGap: 3 });
      }
    } else {
      doc.text(value, MARGIN, doc.y, { width, lineGap: 3, paragraphGap: 5 });
    }
    doc.y += gap;
  }

  function metadataRow(entries) {
    const columnWidth = (width - 28) / 2;
    bodyFont();
    const values = entries.map(([label, value]) => [label, plainText(value)]);
    const rowHeight = 20 + Math.max(...values.map(([, value]) =>
      doc.heightOfString(value, { width: columnWidth, lineGap: 2 })));
    if (rowHeight > bottom - contentTop) {
      for (const [label, value] of values) section(label, value);
      return;
    }
    ensureSpace(rowHeight + 14);
    const top = doc.y;
    values.forEach(([label, value], index) => {
      const x = MARGIN + index * (columnWidth + 28);
      doc.font("Helvetica-Bold").fontSize(9).fillColor(MUTED)
        .text(label.toUpperCase(), x, top, { width: columnWidth });
      bodyFont();
      doc.text(value, x, top + 18, { width: columnWidth, lineGap: 2 });
    });
    doc.y = top + rowHeight + 14;
    doc.x = MARGIN;
  }

  if (scopeTemplate) {
    bodyFont();
    doc.text(`Date issued: ${issuedOn}`, MARGIN + width / 2, contentTop, { width: width / 2, align: "right" });
    doc.y = contentTop + 52;
  } else {
    doc.font("Helvetica-Bold").fontSize(9).fillColor(MUTED)
      .text("CERTIFICATE REFERENCE", MARGIN, contentTop, { width: width / 2 });
    bodyFont();
    doc.text(number, MARGIN, contentTop + 14, { width: width / 2 });
    doc.text(`Date issued: ${issuedOn}`, MARGIN + width / 2, contentTop + 14, { width: width / 2, align: "right" });
    doc.y += 24;
  }
  if (customBodyTemplate) {
    renderCertificateBody(doc, snapshot.body, { left: MARGIN, width, ensureSpace, bodyFont });
  } else {
    doc.text("To Whom It May Concern:", MARGIN, doc.y, { width });
    doc.y += 12;
    if (scopeTemplate) {
      doc.text(plainText(predefinedCertificateIntroduction(snapshot)),
        MARGIN, doc.y, { width, lineGap: 4, paragraphGap: 5 });
      doc.y += 22;
      section("Findings and diagnosis", snapshot.statement, { gap: 22, bulleted: true });
      if (snapshot.restPeriod) {
        const rest = formatCertificateRestClause(snapshot.restPeriod).replace(/^, who is /u, "The patient is ");
        doc.text(`${rest}.`, MARGIN, doc.y, { width, lineGap: 4 });
        doc.y += 16;
      }
    } else {
      doc.text(introduction, MARGIN, doc.y, { width, lineGap: 4, paragraphGap: 5 });
      doc.y += 16;
      if (snapshot.consultationDate) {
        metadataRow([["Date of birth", birthDate], ["Consultation date", consultationDate]]);
      } else {
        section("Date of birth", birthDate, { gap: 14 });
      }
      section("Medical statement", snapshot.statement, { gap: 20 });
    }
    section("Remarks and recommendations", snapshot.recommendations, { gap: 20 });
    if (scopeTemplate) {
      bodyFont();
      const request = plainText(predefinedCertificateRequest(snapshot));
      ensureSpace(Math.min(doc.heightOfString(request, { width, lineGap: 4 }) + 22, bottom - contentTop));
      doc.text(request, MARGIN, doc.y, { width, lineGap: 4 });
      doc.y += 22;
    }
    if (!scopeTemplate) section("Purpose", snapshot.purpose);
    if (validUntil) section("Valid until", validUntil, { gap: 18 });
  }

  const signatureWidth = 255;
  const signatureX = doc.page.width - MARGIN - signatureWidth;
  const signatureImageHeight = brandedTemplate ? 86 : 68;
  const signatureLineOffset = signatureImageHeight + 8;
  doc.font("Helvetica-Bold").fontSize(11);
  const name = plainText(snapshot.doctorName);
  const nameHeight = doc.heightOfString(name, { width: signatureWidth, lineGap: 2 });
  doc.font("Helvetica").fontSize(9);
  const license = `PRC License No. ${plainText(snapshot.licenseNumber)}`;
  const licenseHeight = doc.heightOfString(license, { width: signatureWidth, lineGap: 2 });
  const signatureHeight = signatureLineOffset + 9 + nameHeight + licenseHeight + 20;
  const identityFitsWithSignature = signatureHeight + 22 <= bottom - contentTop;
  if (!identityFitsWithSignature) {
    // Unusually long supplied identities still print in full, using ordinary
    // page flow before the final signature rather than overflowing a fixed box.
    section("Certifying doctor", name);
    section("PRC License No.", snapshot.licenseNumber);
  }
  // Keep the doctor's complete identity, vector signature and verification QR
  // together on the final page. Nothing is drawn into a fixed-height text box.
  const closingHeight = Math.max(identityFitsWithSignature ? signatureHeight : signatureLineOffset + 28, verificationHeight);
  ensureSpace(closingHeight + 22);
  const signatureTop = Math.max(doc.y + 15, bottom - closingHeight - 3);
  const signatureScale = signatureWidth / 600;
  doc.save().strokeColor(INK).fillColor(INK).lineWidth(1.15).lineCap("round").lineJoin("round");
  for (const stroke of signatureImage || (brandedTemplate && preview) ? [] : strokes) {
    if (!stroke.length) continue;
    if (stroke.length === 1) {
      doc.circle(signatureX + stroke[0][0] * signatureScale,
        signatureTop + stroke[0][1] * signatureScale, 0.6).fill();
      continue;
    }
    doc.moveTo(signatureX + stroke[0][0] * signatureScale,
      signatureTop + stroke[0][1] * signatureScale);
    for (const [x, y] of stroke.slice(1)) {
      doc.lineTo(signatureX + x * signatureScale, signatureTop + y * signatureScale);
    }
    doc.stroke();
  }
  doc.restore();
  if (signatureImage) {
    const image = doc.openImage(signatureImage);
    const scale = Math.min(signatureWidth / image.width, signatureImageHeight / image.height);
    const displayedWidth = image.width * scale;
    const displayedHeight = image.height * scale;
    doc.image(image, signatureX + (signatureWidth - displayedWidth) / 2,
      signatureTop + (signatureImageHeight - displayedHeight) / 2,
      { width: displayedWidth, height: displayedHeight });
  }
  const signatureLine = signatureTop + signatureLineOffset;
  doc.moveTo(signatureX, signatureLine).lineTo(signatureX + signatureWidth, signatureLine)
    .strokeColor(RULE).lineWidth(0.7).stroke();
  if (identityFitsWithSignature) {
    doc.font("Helvetica-Bold").fontSize(11).fillColor(INK)
      .text(name, signatureX, signatureLine + 9, { width: signatureWidth, lineGap: 2 });
    doc.font("Helvetica").fontSize(9).fillColor(MUTED)
      .text(license, signatureX, doc.y + 4, { width: signatureWidth, lineGap: 2 });
  } else {
    doc.font("Helvetica").fontSize(9).fillColor(MUTED)
      .text("Doctor's signature", signatureX, signatureLine + 9, { width: signatureWidth });
  }

  drawVerification(signatureTop + Math.max(0, closingHeight - verificationHeight - 14));

  const pages = doc.bufferedPageRange();
  for (let index = 0; index < pages.count; index += 1) {
    doc.switchToPage(pages.start + index);
    const previousBottomMargin = doc.page.margins.bottom;
    // The footer deliberately sits below the body margin. PDFKit still wraps
    // when width is set, even with lineBreak:false; temporarily open that area
    // so writing a footer cannot create an anonymous extra page.
    doc.page.margins.bottom = 0;
    if (brandedTemplate && !scopeTemplate) {
      ["#178A91", "#13777C", "#116267", "#0C4549"].forEach((color, segment) => {
        doc.rect(segment * doc.page.width / 4, doc.page.height - 12,
          doc.page.width / 4, 12).fill(color);
      });
    }
    const footerY = doc.page.height - 41;
    doc.moveTo(MARGIN, footerY - 9).lineTo(doc.page.width - MARGIN, footerY - 9)
      .strokeColor(RULE).lineWidth(0.7).stroke();
    doc.font("Helvetica").fontSize(8).fillColor(MUTED)
      .text(preview ? "DRAFT — Not for use" : `Certificate ${number}`,
        MARGIN, footerY, { width: width - 85, lineBreak: false });
    doc.text(`Page ${index + 1} of ${pages.count}`, doc.page.width - MARGIN - 85, footerY, {
      width: 85, align: "right", lineBreak: false,
    });
    doc.page.margins.bottom = previousBottomMargin;
  }
  doc.end();
  return completed;
}
