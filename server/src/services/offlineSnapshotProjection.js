import { offlineDigest } from "../security/offlineGrantCrypto.js";
import { offlineFailure } from "./offlinePersonnelService.js";
import { orderQueueBoard, queueLaneOf } from "./queueOrderService.js";

export const patientSelect = { id: true, firstName: true, middleName: true, lastName: true, suffix: true,
  dateOfBirth: true, contactNumber: true, updatedAt: true };
export const queueSelect = { id: true, patientId: true, appointmentId: true, queueNumber: true, status: true,
  checkedInAt: true, updatedAt: true, priorityRequest: { select: { id: true, category: true, status: true, verifiedAt: true } },
  appointment: { select: { startTime: true, bookingPath: true } } };
export const visitSelect = { id: true, patientId: true, doctorId: true, status: true, source: true, bookingPath: true,
  startTime: true, endTime: true, reasonForVisit: true, diagnosis: true, updatedAt: true,
  queue: { select: { id: true, queueSessionId: true, status: true, updatedAt: true } } };
export const billSelect = { id: true, appointmentId: true, doctorServicePriceRuleId: true, billRevision: true,
  subtotal: true, totalDiscount: true, amountDue: true, amountPaid: true, method: true, status: true, isPosted: true,
  updatedAt: true, gatewayOperationToken: true, gatewayOperationKind: true, paymongoCheckoutSessionId: true, paymongoCheckoutUrl: true, paymongoPaymentId: true,
  paymongoPaymentIntentId: true, paymongoStatus: true, paymongoWebhookEventId: true, paymongoQrGeneratedAt: true,
  lineItems: { select: { id: true, label: true, amount: true, sortOrder: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }], take: 22 },
  discounts: { select: { discountRuleId: true, priorityRequestId: true, amount: true }, orderBy: { discountRuleId: "asc" }, take: 101 } };

export function versioned(row) { return { ...row, version: offlineDigest(row) }; }
export function exactMoney(value) {
  const result = value.toFixed(2);
  if (!/^\d{1,8}\.\d{2}$/.test(result)) offlineFailure("OFFLINE_RATE_INVALID", "An amount is outside the supported offline range.", 409);
  return result;
}
export function patientProjection(row) {
  return versioned({ id: row.id, name: [row.firstName, row.middleName, row.lastName, row.suffix].filter(Boolean).join(" "),
    dateOfBirth: row.dateOfBirth.toISOString().slice(0, 10), contactNumberSuffix: row.contactNumber.slice(-4), updatedAt: row.updatedAt.toISOString() });
}
export function visitProjection(row, role, bill, pendingCheckoutReview = false) {
  const common = { id: row.id, patientId: row.patientId, doctorId: row.doctorId, status: row.status,
    bookingPath: row.bookingPath, source: row.source, startTime: row.startTime, endTime: row.endTime,
    updatedAt: row.updatedAt.toISOString(), queueEntryId: row.queue?.id ?? null, queueStatus: row.queue?.status ?? null };
  if (role === "DOCTOR") return versioned({ ...common, reasonForVisit: row.reasonForVisit ?? "", currentDiagnosis: row.diagnosis ?? "",
    baseDiagnosisHash: offlineDigest(row.diagnosis ?? null), canDraftDiagnosis: ["CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"].includes(row.status),
    officialDiagnosisRequiresServing: true });
  return versioned({ ...common, bill: bill ? billProjection(bill, row, pendingCheckoutReview) : null });
}
export function queueProjection(rows) {
  return orderQueueBoard(rows).map((row) => versioned({ id: row.id, patientId: row.patientId, appointmentId: row.appointmentId,
    queueNumber: row.queueNumber, status: row.status, lane: queueLaneOf(row.appointment), boardPosition: row.boardPosition,
    checkedInAt: row.checkedInAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    priority: row.priorityRequest ? { id: row.priorityRequest.id, status: row.priorityRequest.status,
      category: row.priorityRequest.category, verifiedAt: row.priorityRequest.verifiedAt?.toISOString() ?? null } : null }));
}
export function billProjection(row, visit, pendingCheckoutReview = false) {
  if (row.lineItems.length > 21 || row.discounts.length > 100) offlineFailure("OFFLINE_SNAPSHOT_TOO_LARGE", "A prepared bill exceeds the offline item budget.", 413);
  const amountDue = exactMoney(row.amountDue);
  const gatewayStatus = String(row.paymongoStatus ?? "").toLowerCase();
  const terminalGatewayStatuses = ["expired", "cancelled", "failed"];
  const activeCheckout = Boolean(row.paymongoCheckoutSessionId || row.paymongoCheckoutUrl) && !terminalGatewayStatuses.includes(gatewayStatus);
  const activeQr = Boolean(row.paymongoQrGeneratedAt && row.paymongoPaymentIntentId)
    && !terminalGatewayStatuses.includes(gatewayStatus);
  const gatewayActivity = Boolean(row.gatewayOperationToken || row.gatewayOperationKind || row.paymongoPaymentId || row.paymongoWebhookEventId
    || activeCheckout || activeQr || pendingCheckoutReview);
  const additional = row.lineItems.filter((item) => item.sortOrder > 0);
  const additionalCentavos = additional.reduce((sum, item) => sum + Number(exactMoney(item.amount).replace(".", "")), 0);
  const subtotalCentavos = Number(exactMoney(row.subtotal).replace(".", ""));
  return { id: row.id, appointmentId: row.appointmentId, doctorServicePriceRuleId: row.doctorServicePriceRuleId,
    billRevision: row.billRevision, updatedAt: row.updatedAt.toISOString(), currency: "PHP",
    subtotal: exactMoney(row.subtotal), totalDiscount: exactMoney(row.totalDiscount), amountDue, amountPaid: exactMoney(row.amountPaid),
    method: row.method, status: row.status, isPosted: row.isPosted, hasGatewayActivity: gatewayActivity,
    captureSnapshot: { rateRuleId: null, rateUpdatedAt: null, rateAmountCentavos: subtotalCentavos - additionalCentavos,
      lineItems: additional.map((item) => ({ label: item.label, amountCentavos: Number(exactMoney(item.amount).replace(".", "")) })),
      subtotalCentavos, discountCentavos: Number(exactMoney(row.totalDiscount).replace(".", "")), amountDueCentavos: Number(amountDue.replace(".", "")) },
    cashEligible: visit.status === "COMPLETED" && Boolean(visit.diagnosis?.trim()) && row.method === "CASH"
      && row.status === "UNPAID" && row.isPosted && !gatewayActivity && row.amountPaid.isZero()
      && row.amountDue.greaterThan(0) && row.amountDue.lessThanOrEqualTo(1_000_000),
    lineItems: row.lineItems.map((item) => ({ id: item.id, label: item.label, amount: exactMoney(item.amount), sortOrder: item.sortOrder })),
    discounts: row.discounts.map((d) => ({ discountRuleId: d.discountRuleId, priorityRequestId: d.priorityRequestId, amount: exactMoney(d.amount) })) };
}
