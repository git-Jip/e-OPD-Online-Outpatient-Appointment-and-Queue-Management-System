import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { renderReportPdf } from "../../src/services/reportPdfService.js";

function pageTextStreams(bytes) {
  const source = bytes.toString("latin1");
  const pageCount = [...source.matchAll(/\/Type\s*\/Page\b/gu)].length;
  const streams = [];
  for (const match of source.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/gu)) {
    try {
      const content = inflateSync(Buffer.from(match[1], "latin1")).toString("latin1");
      if (content.includes("/I1 Do") && content.includes("BT")) streams.push(content);
    } catch {
      // Images and other streams are not page text content.
    }
  }
  assert.equal(streams.length, pageCount, "every PDF page should have a content stream");
  return streams.map((content) =>
    [...content.matchAll(/\[([^\]]+)\]\s*TJ/gu)]
      .map((run) =>
        [...run[1].matchAll(/<([0-9A-Fa-f]+)>/gu)]
          .map((part) => Buffer.from(part[1], "hex").toString("latin1"))
          .join(""),
      )
      .join("\n"),
  );
}

const directory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-report-pdf-"));
const output = path.join(directory, "long-diagnosis.pdf");
const longAuthorOutput = path.join(directory, "long-author.pdf");
const longAuthorPagedOutput = path.join(directory, "long-author-paged.pdf");
const missingLogoOutput = path.join(directory, "missing-logo.pdf");
const baseReport = {
  type: "PATIENT_VISITS",
  headers: [
    { key: "patient", label: "Patient" },
    { key: "diagnosis", label: "Diagnosis" },
  ],
  rows: [
    { patient: "Test Patient", diagnosis: "Dx\n".repeat(250) },
    { patient: "Other Patient", diagnosis: "W".repeat(1000) },
  ],
  generatedBy: { name: "Test Staff", position: "OPD Staff" },
};

try {
  await renderReportPdf({ ...baseReport, storagePath: output });
  const pages = pageTextStreams(await fs.readFile(output));
  assert.ok(pages.length >= 3, "long diagnosis should span several pages");
  for (const [index, page] of pages.entries()) {
    assert.match(page, /Completed Patient Visits Report/u);
    assert.match(page, /Diagnosis/u);
    assert.match(page, new RegExp(`Page ${index + 1} of ${pages.length}`, "u"));
  }
  assert.equal(pages.join("\n").match(/Dx/gu)?.length, 250);
  assert.equal(pages.join("\n").match(/W/gu)?.length, 1000);

  const longAuthor = {
    name: ["F".repeat(100), "M".repeat(100), "L".repeat(100), "S".repeat(20)].join(" "),
    position: "P".repeat(100),
  };
  await renderReportPdf({
    ...baseReport,
    rows: [{ patient: "Test Patient", diagnosis: "Routine visit" }],
    generatedBy: longAuthor,
    storagePath: longAuthorOutput,
  });
  const authorPages = pageTextStreams(await fs.readFile(longAuthorOutput));
  assert.equal(authorPages.length, 1, "a long staff identity must not add an unheaded page");
  assert.match(authorPages[0], /Completed Patient Visits Report/u);
  assert.match(authorPages[0], /Page 1 of 1/u);
  const printedIdentity = authorPages[0].replace(/\s/gu, "");
  for (const segment of [...longAuthor.name.split(" "), longAuthor.position]) {
    assert.ok(printedIdentity.includes(segment), "the complete staff identity should print");
  }
  await renderReportPdf({
    ...baseReport,
    generatedBy: longAuthor,
    storagePath: longAuthorPagedOutput,
  });
  const authorPaged = pageTextStreams(await fs.readFile(longAuthorPagedOutput));
  assert.ok(authorPaged.length >= 3);
  for (const [index, page] of authorPaged.entries()) {
    assert.match(page, /Completed Patient Visits Report/u);
    assert.match(page, /Diagnosis/u);
    assert.match(page, new RegExp(`Page ${index + 1} of ${authorPaged.length}`, "u"));
    for (const segment of [...longAuthor.name.split(" "), longAuthor.position]) {
      assert.ok(page.replace(/\s/gu, "").includes(segment));
    }
  }

  await assert.rejects(
    renderReportPdf({
      ...baseReport,
      storagePath: missingLogoOutput,
      logoPath: path.join(directory, "missing-logo.png"),
    }),
    { code: "ENOENT" },
  );
  await assert.rejects(fs.access(missingLogoOutput), { code: "ENOENT" });
  console.log("Long diagnoses and staff identities retain page headings; missing logos fail.");
} finally {
  await fs.rm(output, { force: true });
  await fs.rm(longAuthorOutput, { force: true });
  await fs.rm(longAuthorPagedOutput, { force: true });
  await fs.rm(missingLogoOutput, { force: true });
  await fs.rmdir(directory);
}
