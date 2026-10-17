import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import {
  createReportSchema,
  operationIdSchema,
  paymentQuerySchema,
  recordPaymentSchema,
  verifyPaymentSchema,
} from "../common/validators/operationsSchemas.js";
import {
  createReport,
  getReportDownload,
  listPayments,
  listActiveServicePriceRules,
  listReports,
  recordPayment,
  verifyPayment,
} from "../services/staffOperationsService.js";

export async function getPayments(req, res) {
  const query = paymentQuerySchema.parse(req.query);
  const payments = await listPayments(req.auth.userId, query);
  res.json({ payments });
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
  const reports = await listReports(req.auth.userId);
  res.json({ reports });
}

export async function generateReport(req, res) {
  const input = createReportSchema.parse(req.body);
  const report = await createReport(req.auth.userId, input);
  res.status(201).json({ message: "Report generated successfully.", report });
}

export async function downloadReport(req, res) {
  const { id } = operationIdSchema.parse(req.params);
  const report = await getReportDownload(req.auth.userId, id);
  res.attachment(report.fileName);
  /* Driven by the stored format: a PDF served as text/csv is opened as text by
     the browser and saved with the wrong type by anything that trusts it. */
  res.type(report.format === "PDF" ? "application/pdf" : "text/csv");
  await pipeline(createReadStream(report.storagePath), res);
}
