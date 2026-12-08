import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { requestAuditContext, writeAuditTrail } from "../services/auditService.js";
import { pipeline } from "node:stream/promises";
import {
  createReportSchema,
  exportReportPreviewSchema,
  reportQuerySchema,
  operationIdSchema,
  staffPaymentQuerySchema,
  recordPaymentSchema,
  verifyPaymentSchema,
} from "../common/validators/operationsSchemas.js";
import {
  archiveReport,
  createReport,
  exportReportPreview,
  deleteReport,
  getReportDownload,
  listPayments,
  listActiveServicePriceRules,
  listReports,
  recordPayment,
  restoreReport,
  verifyPayment,
} from "../services/staffOperationsService.js";

export async function getPayments(req, res) {
  const query = staffPaymentQuerySchema.parse(req.query);
  const payments = await listPayments(req.auth.userId, query);
  res.json(query.page ? payments : { payments });
}

export async function getActivePriceRules(_req, res) {
  const priceRules = await listActiveServicePriceRules();
  res.json({ priceRules });
}

export async function savePayment(req, res) {
  const { id } = operationIdSchema.parse(req.params);
  const input = recordPaymentSchema.parse(req.body);
  const payment = await recordPayment(req.auth.userId, id, input);
  res.status(201).json({ message: "Payment record saved.", payment });
}

export async function reviewPayment(req, res) {
  const { id } = operationIdSchema.parse(req.params);
  const input = verifyPaymentSchema.parse(req.body);
  const payment = await verifyPayment(req.auth.userId, id, input);
  res.json({ message: "Payment verification completed.", payment });
}

export async function getReports(req, res) {
  const query = reportQuerySchema.parse(req.query);
  const page = await listReports(req.auth.userId, query);
  res.json(page);
}

export async function generateReport(req, res) {
  const input = createReportSchema.parse(req.body);
  const report = await createReport(req.auth.userId, input);
  res.status(201).json({ message: "Report generated successfully.", report });
}

export async function exportGeneratedPreview(req, res) {
  const input = exportReportPreviewSchema.parse(req.body);
  const report = await exportReportPreview(req.auth.userId, input);
  res.attachment(report.fileName);
  res.type(report.format === "PDF" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.send(report.body);
}

export async function archiveGeneratedReport(req, res) {
  const { id } = operationIdSchema.parse(req.params);
  const report = await archiveReport(req.auth.userId, id);
  res.json({ message: "Report archived.", report });
}

export async function restoreGeneratedReport(req, res) {
  const { id } = operationIdSchema.parse(req.params);
  const report = await restoreReport(req.auth.userId, id);
  res.json({ message: "Report restored.", report });
}

export async function deleteGeneratedReport(req, res) {
  const { id } = operationIdSchema.parse(req.params);
  await deleteReport(req.auth.userId, id);
  res.json({ message: "Report deleted." });
}

export async function downloadReport(req, res) {
  const { id } = operationIdSchema.parse(req.params);
  const report = await getReportDownload(req.auth.userId, id);
  await writeAuditTrail({ ...requestAuditContext(req), action: "REPORT_DOWNLOAD_STARTED", entityType: "REPORT", entityId: id });
  res.attachment(report.fileName);
  res.type({
    PDF: "application/pdf",
    XLSX: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    CSV: "text/csv",
  }[report.format]);
  await pipeline(report.body ? Readable.from([report.body]) : createReadStream(report.storagePath), res);
}
