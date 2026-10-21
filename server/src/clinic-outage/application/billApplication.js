import { randomUUID } from "node:crypto";
import { writeRow, deleteBillItem } from "./domainWrites.js";

export async function applyBill(tx, x) {
  const { payment, snapshot: s, item, at } = x;
  const fields = { doctorServicePriceRuleId: s.rateId, servicePriceRuleId: null, subtotal: s.subtotal, totalDiscount: s.totalDiscount,
    amountDue: s.amountDue, amountPaid: "0.00", method: "CASH", status: "UNPAID", isPosted: x.c.post,
    billRevision: (payment?.billRevision ?? 0) + 1, recordedById: x.p.userId, updatedAt: at };
  if (payment) await writeRow(tx, item, "Payment", payment.id, fields);
  else {
    const nullable = Object.fromEntries(["medicalRequestId", "paymentProvider", "externalReference", "paymongoCheckoutSessionId", "paymongoCheckoutUrl", "paymongoPaymentId",
      "paymongoPaymentIntentId", "paymongoQrPaymentMethodId", "paymongoStatus", "paymongoWebhookEventId", "paymongoCheckoutCreatedAt", "gatewayOperationToken",
      "gatewayOperationKind", "gatewayOperationStartedAt", "paymongoQrGeneratedAt", "paymongoQrExpiresAt", "paidAt", "onsitePaymentRequestedAt", "verifiedById", "verifiedAt", "rejectionReason"].map(key => [key, null]));
    await writeRow(tx, item, "Payment", x.paymentId, { ...nullable, ...fields, appointmentId: x.visit.id, createdAt: at }, true);
  }
  for (const line of payment?.lineItems ?? []) await deleteBillItem(tx, item, line);
  const lines = [s.base, ...s.lineItems];
  for (const [sortOrder, line] of lines.entries()) await writeRow(tx, item, "PaymentLineItem", randomUUID(), {
    paymentId: x.paymentId, label: line.label, amount: line.amount, sortOrder, createdAt: at }, true, x.paymentId);
}
