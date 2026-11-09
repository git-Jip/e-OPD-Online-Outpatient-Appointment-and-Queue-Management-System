import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pdfStreams } from "../helpers/pdfStreams.js";
import { renderReportPdf } from "../../src/services/reportPdfService.js";

function pageTextStreams(bytes) {
  const source = bytes.toString("latin1");
  const pageCount = [...source.matchAll(/\/Type\s*\/Page\b/gu)].length;
  const streams = pdfStreams(bytes).filter(content => content.includes("/I1 Do") && content.includes("BT"));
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
const summaryOutputs = [];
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
  assert.match(pages.at(-1), /Total: 2 completed visits/u);
  assert.equal(pages.join("\n").match(/Total: /gu)?.length, 1);

  for (const [type, label] of [["APPOINTMENTS", "appointments"], ["QUEUE", "queue entries"],
    ["DOCTOR_SCHEDULES", "schedules"], ["PATIENT_VISITS", "completed visits"]]) {
    for (const count of [0, 2]) {
      const storagePath = path.join(directory, `${type}-${count}.pdf`);
      summaryOutputs.push(storagePath);
      await renderReportPdf({ ...baseReport, type, storagePath,
        rows: Array.from({ length: count }, (_, index) => ({ patient: `Patient ${index}`, diagnosis: "Routine visit" })),
      });
      const text = pageTextStreams(await fs.readFile(storagePath));
      assert.match(text.at(-1), new RegExp(`Total: ${count} ${label}`, "u"));
    }
  }
  for (const count of [0, 60]) {
    const storagePath = path.join(directory, `payment-total-${count}.pdf`);
    summaryOutputs.push(storagePath);
    await renderReportPdf({ ...baseReport, type: "PAYMENTS", storagePath,
      headers: [{ key: "patient", label: "Patient" }, { key: "due", label: "Amount Due", align: "right" },
        { key: "paid", label: "Amount Paid", align: "right" }],
      rows: Array.from({ length: count }, (_, index) => ({ patient: `Patient ${index}`, due: "20.10", paid: "10.20" })),
    });
    const paymentPages = pageTextStreams(await fs.readFile(storagePath));
    if (count) assert.ok(paymentPages.length > 1);
    assert.match(paymentPages.at(-1), /Total/u);
    assert.ok(paymentPages.at(-1).includes(count ? "PHP 1,206.00" : "PHP 0.00"));
    assert.ok(paymentPages.at(-1).includes(count ? "PHP 612.00" : "PHP 0.00"));
  }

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
  for (const filename of summaryOutputs) await fs.rm(filename, { force: true });
  await fs.rm(output, { force: true });
  await fs.rm(longAuthorOutput, { force: true });
  await fs.rm(longAuthorPagedOutput, { force: true });
  await fs.rm(missingLogoOutput, { force: true });
  await fs.rmdir(directory);
}
