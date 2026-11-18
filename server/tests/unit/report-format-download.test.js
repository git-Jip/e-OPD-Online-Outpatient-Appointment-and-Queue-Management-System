import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import test from "node:test";

const directory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-report-download-"));
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
process.env.EXPORT_DIRECTORY = directory;
const { prisma } = await import("../../src/config/prisma.js");
const { downloadReport, generateReport } = await import("../../src/controllers/staffOperationsController.js");
const { createReport } = await import("../../src/services/staffOperationsService.js");
const { createReportSchema, reportQuerySchema } = await import("../../src/common/validators/operationsSchemas.js");
const reportId = "11111111-1111-4111-8111-111111111111";
function replace(t, model, key, implementation) {
  const original = model[key];
  model[key] = t.mock.fn(implementation);
  t.after(() => { model[key] = original; });
  return model[key];
}

test("Excel and PDF downloads use the correct file type; older CSV downloads retain ownership checks", async t => {
  replace(t, prisma.oPDStaff, "findUnique", async () => ({ isActive: true }));
  replace(t, prisma.auditTrail, "create", async () => ({}));
  for (const [format, mime, bytes] of [
    ["XLSX", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", Buffer.from("PK-fixture")],
    ["PDF", "application/pdf", Buffer.from("%PDF-fixture")],
    ["CSV", "text/csv", Buffer.from("Patient,Amount\r\nFixture,200\r\n")],
  ]) {
    const fileName = `report.${format.toLowerCase()}`;
    const storagePath = path.join(directory, fileName);
    await fs.writeFile(storagePath, bytes);
    const lookup = replace(t, prisma.report, "findFirst", async () => ({ type: "PATIENT_VISITS", format, fileName, storagePath }));
    const response = new PassThrough();
    let contentType, attachment;
    response.type = value => { contentType = value; };
    response.attachment = value => { attachment = value; };
    const chunks = [];
    response.on("data", chunk => chunks.push(chunk));
    await downloadReport({ auth: { userId: "staff-fixture" }, params: { id: reportId }, get: () => null }, response);
    assert.equal(contentType, mime);
    assert.equal(attachment, fileName);
    assert.deepEqual(Buffer.concat(chunks), bytes);
    assert.deepEqual(lookup.mock.calls[0].arguments[0].where, { id: reportId, generatedById: "staff-fixture", status: "READY" });
  }
});

test("CSV and unknown formats cannot create new report records", async t => {
  const create = replace(t, prisma.report, "create", async () => assert.fail("invalid format must not reach storage"));
  for (const format of ["CSV", "XLS", "HTML"]) {
    await assert.rejects(generateReport({ auth: { userId: "staff-fixture" }, body: { type: "PAYMENTS", format } }, {}));
  }
  assert.equal(create.mock.calls.length, 0);
});

test("retired completed patient visit reports reject generation while historical filters remain valid", async t => {
  replace(t, prisma.oPDStaff, "findUnique", async () => ({ isActive: true }));
  const create = replace(t, prisma.report, "create", async () => assert.fail("retired reports must not reach storage"));
  for (const format of ["XLSX", "PDF"]) {
    const input = { type: "PATIENT_VISITS", format };
    await assert.rejects(generateReport({ auth: { userId: "staff-fixture" }, body: input }, {}));
    await assert.rejects(createReport("staff-fixture", input), { statusCode: 400 });
  }
  for (const type of ["APPOINTMENTS", "QUEUE", "PAYMENTS", "DOCTOR_SCHEDULES"]) {
    assert.equal(createReportSchema.parse({ type }).type, type);
  }
  assert.equal(reportQuerySchema.parse({ type: "PATIENT_VISITS" }).type, "PATIENT_VISITS");
  assert.equal(create.mock.calls.length, 0);
});
