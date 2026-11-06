import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { inflateSync } from "node:zlib";
import sharp from "sharp";
import { renderMedicalCertificatePdf } from "../../src/services/medicalCertificatePdfService.js";

function readPages(bytes) {
  assert.ok(Buffer.isBuffer(bytes));
  assert.equal(bytes.subarray(0, 5).toString(), "%PDF-");
  const source = bytes.toString("latin1");
  const pages = [];
  // PDFKit writes LF separators. A trailing CR can be part of the compressed stream.
  for (const match of source.matchAll(/stream\n([\s\S]*?)\nendstream/gu)) {
    let content;
    try {
      content = inflateSync(Buffer.from(match[1], "latin1")).toString("latin1");
    } catch {
      continue;
    }
    if (!content.includes("BT") || !content.includes("/I1 Do")) continue;
    const text = [...content.matchAll(/\[([^\]]+)\]\s*TJ/gu)]
      .map((run) => [...run[1].matchAll(/<([0-9A-Fa-f]+)>/gu)]
        .map((part) => Buffer.from(part[1], "hex").toString("latin1")).join(""))
      .join("\n");
    pages.push({ text, content });
  }
  assert.equal(pages.length, [...source.matchAll(/\/Type\s*\/Page\b/gu)].length);
  return { pages, source };
}

const snapshot = {
  patientName: "Ana Test Patient",
  dateOfBirth: "1995-03-12",
  consultationDate: "2026-10-30",
  doctorName: "Juan Test Doctor",
  licenseNumber: "0012345",
  purpose: "Employment",
  statement: "The patient attended an outpatient consultation on the stated date.",
  recommendations: "Follow the recommendations discussed during the consultation.",
  issueDate: "2026-10-30",
  validUntil: "2026-11-02",
  signature: [[[30, 90], [100, 40], [180, 110], [320, 45], [460, 80]]],
};
const issued = {
  snapshot,
  certificateNumber: "MC-20261030-TEST-001",
  verificationUrl: "https://hospital.example/verify/opaque-test-token",
};

const normal = readPages(await renderMedicalCertificatePdf(issued));
assert.equal(normal.pages.length, 1, "a normal certificate should fit one A4 page");
assert.match(normal.source, /\/MediaBox \[0 0 595\.28 841\.89\]/u);
for (const expected of [
  "MEDICAL CERTIFICATE", "To Whom It May Concern:", "Date issued: October 30, 2026",
  snapshot.patientName, snapshot.doctorName, "REMARKS AND RECOMMENDATIONS",
  "PRC License No. 0012345", "MC-20261030-TEST-001", "November 2, 2026",
  "Verify this certificate", "Page 1 of 1",
]) assert.ok(normal.pages[0].text.includes(expected), expected);
assert.match(normal.source, /hospital\.example\/verify\/opaque-test-token/u);
assert.match(normal.pages[0].content, /305\.03 [\d.]+ m\n334\.78 [\d.]+ l/u,
  "the vector signature should sit on the right side of the closing block");

const uploadedSignature = await readFile(new URL("../../src/assets/brand/logo-lockup.png", import.meta.url));
const imageSnapshot = { ...snapshot, signature: [], signatureImage: {
  dataUrl: `data:image/png;base64,${uploadedSignature.toString("base64")}`, mimeType: "image/png",
} };
const imageCertificate = readPages(await renderMedicalCertificatePdf({ ...issued, snapshot: imageSnapshot }));
assert.match(imageCertificate.pages[0].content, /\/I2 Do/u, "an issued certificate should embed the uploaded signature");
assert.match(imageCertificate.pages[0].content, /\/I3 Do/u, "an issued certificate should retain the verification QR");
const imagePreview = readPages(await renderMedicalCertificatePdf({ ...issued, snapshot: imageSnapshot, preview: true }));
assert.ok(!imagePreview.pages[0].content.includes("/I2 Do"), "draft previews must not apply a saved signature");

const draft = readPages(await renderMedicalCertificatePdf({ ...issued, preview: true }));
assert.ok(!draft.source.includes("opaque-test-token"), "preview must not embed a real URL");
assert.ok(!draft.source.includes("MC-20261030-TEST-001"), "preview must not use an issued number");
assert.match(draft.pages[0].text, /DRAFT/u);
assert.match(draft.pages[0].text, /Not for use/u);
assert.match(draft.pages[0].text, /available when\s+issued/u);

const longStatement = Array.from({ length: 160 }, (_, index) => `STATEMENT_${index}_END`).join("\n");
const longRecommendations = Array.from({ length: 80 }, (_, index) => `RECOMMENDATION_${index}_END`).join("\n");
const long = readPages(await renderMedicalCertificatePdf({
  ...issued,
  snapshot: { ...snapshot, statement: longStatement, recommendations: longRecommendations },
}));
assert.ok(long.pages.length > 3, "long narrative should flow onto headed pages");
for (const [index, page] of long.pages.entries()) {
  assert.match(page.text, /MEDICAL CERTIFICATE/u);
  assert.ok(page.text.includes(`Page ${index + 1} of ${long.pages.length}`));
  assert.equal(page.text.includes("Verify this certificate"), index === long.pages.length - 1,
    "the verification block belongs on the final page only");
}
const longText = long.pages.map((page) => page.text).join("\n");
for (const line of [...longStatement.split("\n"), ...longRecommendations.split("\n")]) {
  assert.ok(longText.includes(line), `Missing narrative line: ${line}`);
}

const unbroken = readPages(await renderMedicalCertificatePdf({
  ...issued, snapshot: { ...snapshot, statement: "Z".repeat(5000), recommendations: "" },
}));
assert.equal(unbroken.pages.map((page) => page.text).join("").match(/Z/gu)?.length, 5000,
  "an unbroken word must wrap without losing characters");

const longName = Array.from({ length: 80 }, (_, index) => `DOCTOR_NAME_${index}_END`).join("\n");
const longIdentity = readPages(await renderMedicalCertificatePdf({
  ...issued, snapshot: { ...snapshot, doctorName: longName },
}));
const identityText = longIdentity.pages.map((page) => page.text).join("\n");
for (const line of longName.split("\n")) assert.ok(identityText.includes(line));
assert.ok(longIdentity.pages.at(-1).text.includes("Verify this certificate"));

const withoutExpiry = readPages(await renderMedicalCertificatePdf({
  ...issued, snapshot: { ...snapshot, validUntil: null, recommendations: "" },
}));
assert.ok(!withoutExpiry.pages[0].text.includes("VALID UNTIL"));
assert.ok(!withoutExpiry.pages[0].text.includes("RECOMMENDATIONS"));
const withoutConsultation = readPages(await renderMedicalCertificatePdf({
  ...issued, snapshot: { ...snapshot, consultationDate: null },
}));
assert.ok(!withoutConsultation.pages[0].text.includes("CONSULTATION DATE"),
  "a certificate without a related consultation should not assert a consultation date");

const scopeSnapshot = {
  ...imageSnapshot,
  template: "PATIENT_SCOPE_V1",
  doctorSpecialization: "Internal Medicine",
  doctorSubSpecialization: "Gastroenterology",
  statement: "- Fit to resume usual activities.\n- Follow the advice discussed with the doctor.",
  recommendations: "",
  consultationDate: null,
  validUntil: null,
};
const scopeCertificate = readPages(await renderMedicalCertificatePdf({ ...issued, snapshot: scopeSnapshot }));
assert.equal(scopeCertificate.pages.length, 1, "a short scope certificate fits a single A4 page");
for (const expected of ["MEDICAL CERTIFICATE", "OUTPATIENT DEPARTMENT", "SCOPE AND REMARKS", "To Whom It May Concern:",
  "This medical certificate is issued for Ana Test Patient.",
  "PRC License No. 0012345", "Fit to resume usual activities."]) {
  assert.ok(scopeCertificate.pages[0].text.includes(expected), expected);
}
const scopeParagraph = scopeCertificate.pages[0].text.replace(/\s+/gu, " ");
assert.ok(scopeParagraph.includes("The issuing physician specializes in Internal Medicine, with a focus on Gastroenterology."));
assert.ok(scopeParagraph.includes("The physician's scope and remarks are provided below."));
assert.ok(!scopeParagraph.includes("DOCTOR'S SPECIALIZATION"), "specialization belongs in the introduction, not a separate heading");
const withoutSubSpecialization = readPages(await renderMedicalCertificatePdf({
  ...issued, snapshot: { ...scopeSnapshot, doctorSubSpecialization: null },
}));
assert.ok(withoutSubSpecialization.pages[0].text.replace(/\s+/gu, " ")
  .includes("The issuing physician specializes in Internal Medicine. The physician's scope and remarks are provided below."));
const repeatedSpecialization = readPages(await renderMedicalCertificatePdf({
  ...issued, snapshot: { ...scopeSnapshot, doctorSubSpecialization: "internal medicine" },
}));
assert.ok(!repeatedSpecialization.pages[0].text.includes("with a focus on"), "identical specialty and subspecialty must not repeat");
assert.ok(!scopeCertificate.pages[0].text.includes("MEDICAL STATEMENT"));
assert.ok(!scopeCertificate.pages[0].text.includes("CONSULTATION DATE"));
assert.match(scopeCertificate.pages[0].content, /\/I2 Do/u, "the scope layout retains the doctor's uploaded signature");
assert.match(scopeCertificate.pages[0].content, /76 0 0 -76 92\.5 [\d.]+ cm\s*\/I3 Do/u,
  "the scope layout places the QR in the lower-left verification box");
const scopePreview = readPages(await renderMedicalCertificatePdf({ ...issued, snapshot: scopeSnapshot, preview: true }));
assert.ok(!scopePreview.source.includes("opaque-test-token"));
assert.ok(!scopePreview.pages[0].content.includes("/I2 Do"), "scope previews have no applied signature or real QR");
assert.match(scopePreview.pages[0].text, /available when\s+issued/u);
assert.match(scopePreview.pages[0].text, /DRAFT/u);
const longScopes = Array.from({ length: 120 }, (_, index) => `SCOPE_${index}_END`).join("\n");
const pagedScope = readPages(await renderMedicalCertificatePdf({
  ...issued, snapshot: { ...scopeSnapshot, statement: longScopes },
}));
assert.ok(pagedScope.pages.length > 2);
for (const [index, page] of pagedScope.pages.entries()) {
  assert.ok(page.text.includes("MEDICAL CERTIFICATE"), "scope continuation pages retain their header");
  assert.ok(page.text.includes(`Page ${index + 1} of ${pagedScope.pages.length}`));
}
const scopeText = pagedScope.pages.map((page) => page.text).join("\n");
for (const line of longScopes.split("\n")) assert.ok(scopeText.includes(line), `Missing scope: ${line}`);

function embeddedImageSizes(source) {
  return [...source.matchAll(/\d+ 0 obj\r?\n([\s\S]*?)endobj/gu)]
    .filter(([, object]) => /\/Subtype \/Image\b/u.test(object))
    .map(([, object]) => ({ width: Number(object.match(/\/Width (\d+)/u)?.[1]), height: Number(object.match(/\/Height (\d+)/u)?.[1]) }));
}
const ink = await sharp({ create: { width: 80, height: 24, channels: 4, background: "#172723" } }).png().toBuffer();
const transparentPadded = await sharp({ create: { width: 1200, height: 400, channels: 4, background: "#00000000" } })
  .composite([{ input: ink, left: 560, top: 188 }]).png().toBuffer();
const whitePadded = await sharp({ create: { width: 1200, height: 400, channels: 4, background: "#FFFFFF" } })
  .composite([{ input: ink, left: 560, top: 188 }]).jpeg({ quality: 95 }).toBuffer();
const sourceSignature = (buffer, mimeType = "image/png") => ({ ...scopeSnapshot, signatureImage: {
  dataUrl: `data:${mimeType};base64,${buffer.toString("base64")}`, mimeType,
} });
for (const [bytes, mimeType] of [[transparentPadded, "image/png"], [whitePadded, "image/jpeg"]]) {
  const before = bytes.toString("base64");
  const enlarged = readPages(await renderMedicalCertificatePdf({ ...issued, snapshot: sourceSignature(bytes, mimeType) }));
  assert.equal(enlarged.pages.length, 1, "padding removal must not force an extra signature page");
  assert.ok(embeddedImageSizes(enlarged.source).some(({ width, height }) => width >= 80 && width < 110 && height >= 24 && height < 50),
    "the embedded signature should contain the ink with a small margin, not the 1200x400 empty canvas");
  const transform = enlarged.pages[0].content.match(/([\d.]+) 0 0 -([\d.]+) [\d.]+ [\d.]+ cm\s*\/I2 Do/u);
  assert.ok(transform && Number(transform[1]) > 220 && Number(transform[2]) >= 80,
    "the actual signature should fill its 255x86-point box without distortion");
  assert.equal(bytes.toString("base64"), before, "rendering must not change the saved signature bytes");
  const paddedPreview = readPages(await renderMedicalCertificatePdf({ ...issued, snapshot: sourceSignature(bytes, mimeType), preview: true }));
  assert.ok(!paddedPreview.pages[0].content.includes("/I3 Do"), "padded signatures remain absent from previews");
}
for (const background of ["#FFFFFF", "#176D6F"]) {
  const uniform = await sharp({ create: { width: 320, height: 100, channels: 3, background } }).png().toBuffer();
  const fallback = readPages(await renderMedicalCertificatePdf({ ...issued, snapshot: sourceSignature(uniform) }));
  assert.ok(embeddedImageSizes(fallback.source).some(({ width, height }) => width === 320 && height === 100),
    "blank and colored images must retain their complete image bounds");
}
await assert.rejects(renderMedicalCertificatePdf({ snapshot }), /requires its number/u);
await assert.rejects(renderMedicalCertificatePdf({
  ...issued, snapshot: { ...snapshot, signature: [[[601, 0]]] },
}), /out of bounds/u);
console.log("Medical certificate PDF: legacy and scope layouts, identity, QR, draft isolation, signatures and lossless pagination passed.");
