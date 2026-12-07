import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { inflateSync } from "node:zlib";
import PDFDocument from "pdfkit";
import sharp from "sharp";
import { renderMedicalCertificatePdf } from "../../src/services/medicalCertificatePdfService.js";
import { CUSTOM_CERTIFICATE_TEMPLATE, createEmptyCertificateBody } from "../../../shared/certificateBody.js";

const headerMetrics = new PDFDocument({ autoFirstPage: false });
const hospitalLines = [
  ["BALAYAN BAYVIEW HOSPITAL AND MEDICAL CENTER", "Helvetica-Bold", 11.5],
  ["Brgy. Langgangan, Balayan, Batangas, Philippines", "Helvetica", 10],
  ["Email: balayanbayviewhospital@yahoo.com", "Helvetica", 10],
  ["Tel. No.: (043) 407-3508", "Helvetica", 10],
].map(([text, font, size]) => ({ text, width: headerMetrics.font(font).fontSize(size).widthOfString(text) }));
headerMetrics.destroy();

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
    const runs = [...content.matchAll(/\[([^\]]+)\]\s*TJ/gu)]
      .map((run) => ({ offset: run.index, text: [...run[1].matchAll(/<([0-9A-Fa-f]+)>/gu)]
        .map((part) => Buffer.from(part[1], "hex").toString("latin1")).join("") }));
    pages.push({ text: runs.map((run) => run.text).join("\n"), content, runs });
  }
  assert.equal(pages.length, [...source.matchAll(/\/Type\s*\/Page\b/gu)].length);
  const document = { pages, source };
  assertWatermarks(document);
  if (pages[0]?.text.includes(hospitalLines[0].text)) assertCenteredHospitalHeader(document);
  return document;
}

function assertCenteredHospitalHeader(document) {
  const pageWidth = Number(document.source.match(/\/MediaBox \[0 0 ([\d.]+) [\d.]+\]/u)?.[1]);
  for (const [index, page] of document.pages.entries()) {
    for (const { text, width } of hospitalLines) {
      const run = page.runs.find(item => item.text === text);
      assert.ok(run, `page ${index + 1}: the hospital header line must be present: ${text}`);
      const position = [...page.content.slice(0, run.offset).matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/gu)].at(-1);
      assert.ok(position, `page ${index + 1}: the header has a PDF text position`);
      const center = Number(position[1]) + width / 2;
      assert.ok(Math.abs(center - pageWidth / 2) < 0.5,
        `page ${index + 1}: ${text} must be centered on the full page; actual ${center.toFixed(2)}pt, expected ${(pageWidth / 2).toFixed(2)}pt`);
    }
  }
}

function assertWatermarks(document) {
  const opacityObjects = new Map([...document.source.matchAll(/(\d+) 0 obj\r?\n([\s\S]*?)endobj/gu)]
    .filter(([, , object]) => /\/Type\s*\/ExtGState\b/u.test(object) && /\/ca\s/u.test(object))
    .map(([, id, object]) => [id, Number(object.match(/\/ca\s+([\d.]+)/u)[1])]));
  const opacityStates = new Map([...document.source.matchAll(/\/(\w+)\s+(\d+) 0 R/gu)]
    .filter(([, , id]) => opacityObjects.has(id))
    .map(([, name, id]) => [name, opacityObjects.get(id)]));

  function graphicsAt(content, offset) {
    let state = { opacity: 1, matrix: [1, 0, 0, 1] };
    const stack = [];
    for (const line of content.slice(0, offset).split("\n")) {
      if (line === "q") stack.push({ ...state });
      else if (line === "Q") state = stack.pop();
      else if (/^\/\w+ gs$/u.test(line)) {
        const opacity = opacityStates.get(line.slice(1, -3));
        if (opacity !== undefined) state = { ...state, opacity };
      } else if (/^(?:-?[\d.]+ ){5}-?[\d.]+ cm$/u.test(line)) {
        const [a, b, c, d] = state.matrix;
        const [e, f, g, h] = line.split(" ").map(Number);
        state = { ...state, matrix: [a * e + c * f, b * e + d * f, a * g + c * h, b * g + d * h] };
      }
    }
    return state;
  }

  for (const [index, page] of document.pages.entries()) {
    const context = `PDF page ${index + 1}`;
    const marks = page.runs.filter((run) => run.text === "BBHMC");
    assert.ok(marks.length >= 4, `${context}: the hospital watermark repeats across the page`);
    const heading = page.runs.find((run) => ["MEDICAL CERTIFICATE", "PROOF OF VISIT"].includes(run.text));
    assert.ok(heading && marks.at(-1).offset < heading.offset, `${context}: watermarks are behind certificate content`);
    for (const mark of [marks[0], marks.at(-1)]) {
      const { opacity, matrix } = graphicsAt(page.content, mark.offset);
      assert.ok(opacity > 0 && opacity <= 0.06, `${context}: watermark graphics stay faint`);
      assert.ok(matrix.every((value) => Math.abs(value) > 0.2 && Math.abs(value) < 0.95),
        `${context}: watermark text is diagonal rather than horizontal or vertical`);
    }
    for (const content of [heading, page.runs.find((run) => /^This (?:medical certificate|is to certify|confirms)/u.test(run.text))].filter(Boolean)) {
      const state = graphicsAt(page.content, content.offset);
      assert.equal(state.opacity, 1, `${context}: watermark transparency must not fade certificate content`);
      assert.deepEqual(state.matrix.map((value) => Math.abs(value)), [1, 0, 0, 1],
        `${context}: watermark rotation must not rotate certificate content`);
    }
  }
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
const longDraft = readPages(await renderMedicalCertificatePdf({
  ...issued, preview: true,
  snapshot: { ...snapshot, statement: longStatement, recommendations: longRecommendations },
}));
assert.equal(longDraft.pages.length, long.pages.length, "draft markings and watermarks must not change narrative pagination");
assert.ok(longDraft.pages.every((page) => page.text.includes("DRAFT")));
assert.ok(!longDraft.source.includes("opaque-test-token"));
const longDraftText = longDraft.pages.map((page) => page.text).join("\n");
for (const line of [...longStatement.split("\n"), ...longRecommendations.split("\n")]) {
  assert.ok(longDraftText.includes(line), `Missing draft narrative line: ${line}`);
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

function assertScopeBullets(document, entries) {
  // PDFKit's built-in Helvetica font encodes the bullet as WinAnsi byte 0x95.
  const firstLines = document.pages.flatMap(({ runs }) => runs.flatMap((run, index) =>
    run.text === "\x95" ? [runs[index + 1]?.text.trim()] : []));
  assert.equal(firstLines.length, entries.length, "each scope entry gets one bullet");
  for (const [index, entry] of entries.entries()) {
    const firstLine = firstLines[index];
    assert.ok(firstLine && (entry === firstLine || entry.startsWith(`${firstLine} `)),
      `Expected a bullet before ${entry}`);
  }
}

const scopeEntries = [
  "Fit to resume usual activities.",
  "Follow the advice discussed with the doctor.",
  "Bring the current medication list.",
  "Return for a follow-up appointment.",
];
const scopeSnapshot = {
  ...imageSnapshot,
  template: "PATIENT_SCOPE_V1",
  patientAddress: "Brgy. Test, Balayan, Batangas, 4213",
  doctorSpecialization: "Internal Medicine",
  doctorSubSpecialization: "Gastroenterology",
  statement: `${scopeEntries[0]}\n \n- ${scopeEntries[1]}\n• ${scopeEntries[2]}\n* ${scopeEntries[3]}\n`,
  recommendations: "",
  consultationDate: "2026-10-30",
  validUntil: null,
};
const scopeCertificate = readPages(await renderMedicalCertificatePdf({ ...issued, snapshot: scopeSnapshot }));
assert.equal(scopeCertificate.pages.length, 1, "a short scope certificate fits a single A4 page");
assertScopeBullets(scopeCertificate, scopeEntries);
for (const expected of ["MEDICAL CERTIFICATE", "FINDINGS AND DIAGNOSIS", "To Whom It May Concern:",
  "OUTPATIENT DEPARTMENT", "CERTIFICATE REFERENCE", "Date issued: October 30, 2026",
  "PRC License No. 0012345", "Fit to resume usual activities."]) {
  assert.ok(scopeCertificate.pages[0].text.includes(expected), expected);
}
const scopeParagraph = scopeCertificate.pages[0].text.replace(/\s+/gu, " ");
assert.ok(scopeParagraph.includes("This is to certify that Ana Test Patient, 31 years old, presently residing at Brgy. Test, Balayan, Batangas, 4213"));
assert.ok(scopeParagraph.includes("has been examined at Balayan Bayview Hospital & Medical Center on October 30, 2026."));
assert.ok(!scopeParagraph.includes("upon the request of"), "the predefined certificate omits the request-purpose paragraph");
assert.ok(!scopeParagraph.includes("except for medico-legal purposes"));
assert.ok(!scopeParagraph.includes("REMARKS AND RECOMMENDATIONS"));
assert.ok(!scopeParagraph.includes("SCOPE AND REMARKS"));
const beforeBirthday = readPages(await renderMedicalCertificatePdf({
  ...issued, snapshot: { ...scopeSnapshot, dateOfBirth: "1995-11-01" },
}));
assert.ok(beforeBirthday.pages[0].text.replace(/\s+/gu, " ").includes("30 years old"), "age uses the issue date and birthday");
const unknownPatientDetails = readPages(await renderMedicalCertificatePdf({
  ...issued, snapshot: { ...scopeSnapshot, dateOfBirth: null, patientAddress: null, consultationDate: null },
}));
const unknownText = unknownPatientDetails.pages[0].text.replace(/\s+/gu, " ");
for (const expected of ["age not recorded", "address not recorded", "Examination date: Not recorded"]) assert.ok(unknownText.includes(expected));
assert.ok(!unknownText.includes("0 years old"), "unknown dates must not invent a patient's age");
assert.ok(!scopeCertificate.pages[0].text.includes("MEDICAL STATEMENT"));
assert.ok(!scopeCertificate.pages[0].text.includes("CONSULTATION DATE"));
assert.match(scopeCertificate.pages[0].content, /\/I2 Do/u, "the scope layout retains the doctor's uploaded signature");
assert.match(scopeCertificate.pages[0].content, /76 0 0 -76 92\.5 [\d.]+ cm\s*\/I3 Do/u,
  "the scope layout places the QR in the lower-left verification box");
const scopePreview = readPages(await renderMedicalCertificatePdf({ ...issued, snapshot: scopeSnapshot, preview: true }));
assertScopeBullets(scopePreview, scopeEntries);
assert.ok(!scopePreview.source.includes("opaque-test-token"));
assert.ok(!scopePreview.pages[0].content.includes("/I2 Do"), "scope previews have no applied signature or real QR");
assert.match(scopePreview.pages[0].text, /available when\s+issued/u);
assert.match(scopePreview.pages[0].text, /DRAFT/u);

const signedProofSnapshot = { ...imageSnapshot, template: "VISIT_PROOF_V1", consultationDate: "2026-10-30", validUntil: null };
const signedProof = readPages(await renderMedicalCertificatePdf({ ...issued, snapshot: signedProofSnapshot }));
assert.equal(signedProof.pages.length, 1);
for (const text of ["OUTPATIENT DEPARTMENT", "PROOF OF VISIT", "CERTIFICATE REFERENCE", "PRC License No. 0012345", "saved signature", "Page 1 of 1"]) {
  assert.ok(signedProof.pages[0].text.includes(text), `signed proof retains ${text}`);
}
assert.match(signedProof.pages[0].content, /\/I2 Do/u, "the automatic proof embeds the saved doctor signature");
assert.match(signedProof.pages[0].content, /\/I3 Do/u, "the automatic proof embeds its verification QR");
assert.ok(!signedProof.pages[0].text.includes("FINDINGS AND DIAGNOSIS"));
await assert.rejects(renderMedicalCertificatePdf({ ...issued, snapshot: { ...signedProofSnapshot, signatureImage: null } }), /saved signature/u);
await assert.rejects(renderMedicalCertificatePdf({ ...issued, snapshot: { ...signedProofSnapshot, licenseNumber: "" } }), /license number/u);
const longScopeEntries = Array.from({ length: 120 }, (_, index) => `SCOPE_${index}_END`);
const wrappedWords = Array.from({ length: 1000 }, (_, index) => `W${String(index).padStart(3, "0")}`);
longScopeEntries.splice(26, 0, wrappedWords.join(" "));
const longScopes = longScopeEntries.join("\n");
const pagedScope = readPages(await renderMedicalCertificatePdf({
  ...issued, snapshot: { ...scopeSnapshot, statement: longScopes },
}));
assert.ok(pagedScope.pages.length > 2);
assertScopeBullets(pagedScope, longScopeEntries);
for (const [index, page] of pagedScope.pages.entries()) {
  assert.ok(page.text.includes("MEDICAL CERTIFICATE"), "scope continuation pages retain their header");
  assert.ok(page.text.includes(`Page ${index + 1} of ${pagedScope.pages.length}`));
}
const wrappedPages = pagedScope.pages.map((page) => page.text.match(/\bW\d{3}\b/gu) ?? [])
  .filter((words) => words.length);
assert.ok(wrappedPages.length > 1, "the long scope entry crosses a page break");
assert.deepEqual(wrappedPages.flat(), wrappedWords, "wrapped scope text is complete");
const pagedScopePreview = readPages(await renderMedicalCertificatePdf({
  ...issued, snapshot: { ...scopeSnapshot, statement: longScopes }, preview: true,
}));
assert.equal(pagedScopePreview.pages.length, pagedScope.pages.length, "draft markings and watermarks must not change scope pagination");
assertScopeBullets(pagedScopePreview, longScopeEntries);
assert.ok(pagedScopePreview.pages.every((page) => page.text.includes("DRAFT")));
assert.ok(!pagedScopePreview.source.includes("opaque-test-token"));
const scopePreviewText = pagedScopePreview.pages.map((page) => page.text).join("\n");
assert.deepEqual(scopePreviewText.match(/\bW\d{3}\b/gu), wrappedWords, "wrapped draft scope text is complete");

const referenceFindings = Array.from({ length: 40 }, (_, index) =>
  `FINDING_${index}_END: Clinical findings confirmed during the consultation.`);
const recommendationCopy = "Preserved recommendation. ".repeat(35);
const referenceOverflow = readPages(await renderMedicalCertificatePdf({
  ...issued, snapshot: { ...scopeSnapshot, statement: referenceFindings.join("\n"), recommendations: recommendationCopy,
    issueDate: "2026-11-14", dateOfBirth: "1995-11-15" },
}));
assert.ok(referenceOverflow.pages.length >= 2, "long findings continue onto another page after the removed sections are omitted");
for (const [index, page] of referenceOverflow.pages.entries()) {
  for (const heading of ["OUTPATIENT DEPARTMENT", "MEDICAL CERTIFICATE"]) {
    assert.ok(page.text.includes(heading), `continuation page ${index + 1} retains ${heading}`);
  }
  const bodyRuns = page.runs.filter(run => /^(?:FINDING_|FINDINGS AND DIAGNOSIS)/u.test(run.text));
  for (const run of bodyRuns) {
    const position = [...page.content.slice(0, run.offset).matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/gu)].at(-1);
    assert.ok(position && 841.89 - Number(position[2]) >= 181,
      `page ${index + 1}: findings must remain below the letterhead rule`);
  }
  assert.equal(page.text.includes("Verify this certificate"), index === referenceOverflow.pages.length - 1,
    "only the final page carries the QR and signature closure");
}
const referenceText = referenceOverflow.pages.map(page => page.text).join(" ").replace(/\s+/gu, " ");
for (const index of referenceFindings.keys()) assert.ok(referenceText.includes(`FINDING_${index}_END`));
assert.equal((referenceText.match(/Preserved recommendation\./gu) ?? []).length, 0,
  "saved recommendations remain omitted from every page of a newly generated predefined certificate");
assert.ok(!referenceText.includes("REMARKS AND RECOMMENDATIONS"));
assert.ok(!referenceText.includes("upon the request of"));

for (const source of [snapshot, scopeSnapshot]) {
  for (const preview of [false, true]) {
    for (const [restPeriod, clause] of [
      [{ type: "DURATION", count: 1, unit: "WEEK" }, "who is advised to rest for 1 week"],
      [{ type: "DURATION", count: 2, unit: "MONTH" }, "who is advised to rest for 2 months"],
      [{ type: "DATE_RANGE", from: "2026-11-12", to: "2026-11-18" },
        "who is advised to rest from November 12, 2026 to November 18, 2026, inclusive"],
    ]) {
      const certificate = readPages(await renderMedicalCertificatePdf({ ...issued, preview, snapshot: { ...source, restPeriod } }));
      const text = certificate.pages.map((page) => page.text).join(" ").replace(/\s+/gu, " ");
      const expected = source.template ? `${clause.replace(/^who is /u, "The patient is ")}.`
        : `This medical certificate is issued for Ana Test Patient, ${clause}.`;
      assert.ok(text.includes(expected), `${source.template ?? "legacy"}, ${preview ? "preview" : "issued"}: saved rest instructions remain in the certificate`);
      assert.equal((text.match(/is advised to rest/gu) ?? []).length, 1, "rest must not appear in a duplicate section");
      assert.ok(text.includes("PRC License No. 0012345"));
      assert.equal(certificate.source.includes("opaque-test-token"), !preview, "rest must preserve preview/issued verification isolation");
      if (source.template) assert.ok(text.includes("31 years old, presently residing at"));
    }
    const cleared = readPages(await renderMedicalCertificatePdf({ ...issued, preview, snapshot: { ...source, restPeriod: null } }));
    const text = cleared.pages.map((page) => page.text).join(" ").replace(/\s+/gu, " ");
    assert.ok(text.includes(source.template ? "This is to certify that Ana Test Patient," : "This medical certificate is issued for Ana Test Patient."));
    assert.ok(!text.includes("is advised to rest"), "clearing a rest period removes its advice");
  }
}
assert.ok(!normal.pages[0].text.includes("who is advised to rest"), "older snapshots without rest remain unchanged");
assert.ok(!scopeParagraph.includes("who is advised to rest"), "older scope snapshots without rest remain unchanged");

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

const customSnapshot = { ...imageSnapshot, template: CUSTOM_CERTIFICATE_TEMPLATE, body: createEmptyCertificateBody() };
const stationery = readPages(await renderMedicalCertificatePdf({ ...issued, snapshot: customSnapshot, preview: true }));
assert.equal(stationery.pages.length, 1);
for (const text of ["OUTPATIENT DEPARTMENT", "MEDICAL CERTIFICATE", "CERTIFICATE REFERENCE", "Date issued:", "DRAFT", "Page 1 of 1", "Verify this certificate", snapshot.doctorName]) {
  assert.ok(stationery.pages[0].text.includes(text), text);
}
for (const text of ["To Whom It May Concern", snapshot.patientName, "MEDICAL STATEMENT", "SCOPE AND REMARKS", "RECOMMENDATIONS", "DATE OF BIRTH", "PURPOSE", "VALID UNTIL"]) {
  assert.ok(!stationery.pages[0].text.includes(text), `Unrequested body content: ${text}`);
}
assert.ok(!stationery.source.includes("opaque-test-token"));
assert.ok(!stationery.pages[0].content.includes("/I2 Do"), "blank preview cannot include an applied signature");

const paragraph = (text, textAlign = "left", bold = false) => ({
  type: "paragraph", attrs: { textAlign },
  content: [{ type: "text", text, ...(bold ? { marks: [{ type: "bold" }] } : {}) }],
});
const listItem = (text) => ({ type: "listItem", content: [paragraph(text)] });
const customBody = { type: "doc", content: [
  paragraph("Custom heading", "center", true),
  paragraph("Written by Doctor Pen\u0303a.", "left"),
  paragraph("Custom right line", "right"),
  { type: "bulletList", content: [listItem("Bullet line")] },
  { type: "orderedList", attrs: { start: 3, type: null }, content: [listItem("Numbered line"), listItem("Following line")] },
] };
const formatted = readPages(await renderMedicalCertificatePdf({ ...issued, snapshot: { ...customSnapshot, body: customBody } }));
assert.equal(formatted.pages.length, 1);
const page = formatted.pages[0];
function textStyle(label) {
  const run = page.runs.find((item) => item.text === label);
  assert.ok(run, label);
  const commands = page.content.slice(0, run.offset);
  const [, x] = [...commands.matchAll(/1 0 0 1 ([\d.]+) [\d.]+ Tm/gu)].at(-1);
  const [, font] = [...commands.matchAll(/\/(F\d+) 11 Tf/gu)].at(-1);
  return { x: Number(x), font };
}
const heading = textStyle("Custom heading");
const leftText = textStyle("Written by Doctor Peña.");
assert.ok(heading.x > leftText.x && textStyle("Custom right line").x > heading.x);
assert.notEqual(heading.font, leftText.font, "bold uses a distinct font from the regular body");
assert.match(page.text, /\x95\nBullet line/u);
assert.match(page.text, /3\.\nNumbered line\n4\.\nFollowing line/u);
assert.match(page.content, /\/I2 Do/u);
assert.match(page.content, /\/I3 Do/u);
await assert.rejects(renderMedicalCertificatePdf({ ...issued, snapshot: {
  ...customSnapshot, body: { type: "doc", content: [paragraph("Unsupported character: →")] },
} }), /characters that the PDF cannot print/u);

const longItems = Array.from({ length: 80 }, (_, index) => `CUSTOM_LINE_${index}_END`);
const longBody = { type: "doc", content: [{ type: "orderedList", content: longItems.map(listItem) }] };
const customPages = readPages(await renderMedicalCertificatePdf({ ...issued, snapshot: { ...customSnapshot, body: longBody } })).pages;
assert.ok(customPages.length > 1);
const customText = customPages.map(page => page.text).join("\n");
longItems.forEach((line, index) => assert.ok(customText.includes(`${index + 1}.\n${line}`), line));
assert.equal(customPages.filter(page => page.text.includes("Verify this certificate")).length, 1);
assert.ok(customPages.at(-1).text.includes("Verify this certificate"));
console.log("Medical certificate PDFs passed for blank stationery, formatted bodies, legacy layouts, draft markings, watermarks, signatures, QR codes and pagination.");
