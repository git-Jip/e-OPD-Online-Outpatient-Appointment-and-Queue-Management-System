import { randomUUID } from "node:crypto";

// These receipts and provider identifiers are captured while hospital writes are paused.
// They supplement an older snapshot without changing its clinical records or bill amounts.
const receiptFields = [
  "amountPaid", "method", "status", "paymentProvider", "externalReference",
  "paymongoCheckoutSessionId", "paymongoCheckoutUrl", "paymongoPaymentId",
  "paymongoPaymentIntentId", "paymongoQrPaymentMethodId", "paymongoStatus",
  "paymongoWebhookEventId", "paymongoCheckoutCreatedAt", "paymongoQrGeneratedAt",
  "paymongoQrExpiresAt", "paidAt", "onsitePaymentRequestedAt", "verifiedAt", "rejectionReason",
];
const comparisonFields = ["amountDue", "billRevision", ...receiptFields];
const paymentSummary = row => ({
  paymentId: row.id, appointmentId: row.appointmentId, medicalRequestId: row.medicalRequestId,
  amountDue: row.amountDue, amountPaid: row.amountPaid, status: row.status,
  method: row.method, reference: row.externalReference,
  checkoutSessionId: row.paymongoCheckoutSessionId, paymentIntentId: row.paymongoPaymentIntentId,
  providerPaymentId: row.paymongoPaymentId,
});

export async function captureHospitalFinancialEvidence(client) {
  const payments = await client.query('SELECT * FROM public."Payment" ORDER BY id');
  const checkouts = await client.query('SELECT * FROM public."PaymentCheckoutSession" ORDER BY id');
  return { capturedAt: new Date().toISOString(), payments: payments.rows, checkouts: checkouts.rows };
}

async function quarantine(client, paymentId, source) {
  await client.query([
    'INSERT INTO public."PaymentCheckoutSession"',
    '(id, "paymentId", lifecycle, "reconciliationStatus", "reconciliationReason",',
    '"paidAmountCentavos", "paidCurrency", "paidAt", "requestPayload", "createdAt", "updatedAt")',
    "VALUES ($1,$2,'PAID_EXCEPTION','PENDING','HOSPITAL_RESTORE_REVIEW',$3,$4,$5,$6,now(),now())",
  ].join(" "), [randomUUID(), paymentId, source ? Math.round(Number(source.amountPaid) * 100) : null,
    source ? "PHP" : null, source?.paidAt ?? null, { recoveryEvidence: source ? paymentSummary(source) : null }]);
}

export async function mergeHospitalFinancialEvidence(client, evidence) {
  const restored = new Map((await client.query('SELECT * FROM public."Payment"')).rows.map(row => [row.id, row]));
  const users = new Set((await client.query('SELECT id FROM public."User"')).rows.map(row => row.id));
  const result = { preservedReceipts: 0, quarantinedBills: 0, missingBills: [], changedBills: [] };
  for (const source of evidence.payments) {
    const bill = restored.get(source.id);
    const hasMoneyOrProvider = Number(source.amountPaid) > 0 || source.paymongoCheckoutSessionId ||
      source.paymongoPaymentIntentId || evidence.checkouts.some(row => row.paymentId === source.id);
    if (!bill) {
      if (hasMoneyOrProvider) result.missingBills.push(paymentSummary(source));
      continue;
    }
    const sameBill = bill.appointmentId === source.appointmentId && bill.medicalRequestId === source.medicalRequestId &&
      Number(bill.amountDue) === Number(source.amountDue) && bill.billRevision === source.billRevision &&
      bill.isPosted === source.isPosted;
    const changed = comparisonFields.some(field => JSON.stringify(bill[field]) !== JSON.stringify(source[field]));
    if (!sameBill) {
      if (changed) result.changedBills.push({ before: paymentSummary(bill), current: paymentSummary(source) });
      if (hasMoneyOrProvider) {
        await quarantine(client, bill.id, source);
        result.quarantinedBills++;
      }
      continue;
    }
    // Keep retained checkout history and add receipts recorded after the selected snapshot.
    for (const row of evidence.checkouts.filter(item => item.paymentId === source.id)) {
      const columns = Object.keys(row);
      const values = columns.map(field => field === "reviewedById" && !users.has(row[field]) ? null : row[field]);
      const quoted = columns.map(field => '"' + field + '"');
      const assignments = columns.filter(field => field !== "id")
        .map(field => '"' + field + '" = EXCLUDED."' + field + '"');
      await client.query('INSERT INTO public."PaymentCheckoutSession" (' + quoted.join(",") + ') VALUES (' +
        values.map((_, index) => "$" + (index + 1)).join(",") + ') ON CONFLICT (id) DO UPDATE SET ' +
        assignments.join(","), values);
    }
    // Do not resurrect a live provider operation: its outcome requires staff review.
    if (source.gatewayOperationToken || bill.gatewayOperationToken) {
      await quarantine(client, bill.id, source);
      result.quarantinedBills++;
    }
    if (changed) {
      const fields = [...receiptFields, "recordedById", "verifiedById"];
      await client.query('UPDATE public."Payment" SET ' +
        fields.map((field, index) => '"' + field + '" = $' + (index + 2)).join(",") +
        ', "gatewayOperationToken" = NULL, "gatewayOperationKind" = NULL, "gatewayOperationStartedAt" = NULL WHERE id = $1',
      [bill.id, ...fields.map(field => ["recordedById", "verifiedById"].includes(field) && !users.has(source[field])
        ? null : source[field])]);
      result.preservedReceipts++;
    } else {
      await client.query('UPDATE public."Payment" SET "gatewayOperationToken" = NULL, "gatewayOperationKind" = NULL, ' +
        '"gatewayOperationStartedAt" = NULL WHERE id = $1', [bill.id]);
    }
  }
  const outstanding = (await client.query('SELECT id FROM public."Payment" WHERE "gatewayOperationToken" IS NOT NULL')).rows;
  for (const bill of outstanding) {
    const pending = await client.query('SELECT id FROM public."PaymentCheckoutSession" WHERE "paymentId" = $1 AND "reconciliationStatus" = \'PENDING\' LIMIT 1', [bill.id]);
    if (!pending.rowCount) {
      await quarantine(client, bill.id, evidence.payments.find(row => row.id === bill.id));
      result.quarantinedBills++;
    }
  }
  await client.query('UPDATE public."Payment" SET "gatewayOperationToken" = NULL, "gatewayOperationKind" = NULL, "gatewayOperationStartedAt" = NULL WHERE "gatewayOperationToken" IS NOT NULL');
  return result;
}

export async function revokeHospitalRestoredAccess(client) {
  const now = new Date();
  for (const table of ["UserAuthSession", "UserSession", "UserMfaSession", "PwaOfflineDevice"]) {
    await client.query('UPDATE public."' + table + '" SET "revokedAt" = $1 WHERE "revokedAt" IS NULL', [now]);
  }
  await client.query('DELETE FROM public."PasswordLoginGrant"');
}

export async function suppressHospitalRestoredDeliveries(client) {
  const result = await client.query([
    'UPDATE public."Notification" SET status = \'FAILED\',',
    '"failureReason" = \'Suppressed after hospital recovery. Review before resending.\'',
    "WHERE channel = 'SMS' AND status IN ('PENDING','PROCESSING')",
  ].join(" "));
  // Old deletion jobs can refer to objects still needed by the safety database.
  await client.query('DELETE FROM public."DoctorPictureCleanup"');
  return result.rowCount;
}
