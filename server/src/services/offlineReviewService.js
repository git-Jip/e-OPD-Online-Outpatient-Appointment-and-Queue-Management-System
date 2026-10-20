import { offlineReviewQuerySchema } from "../common/validators/offlineReviewSchemas.js";
import { authorizeOfflinePersonnel, offlineFailure } from "./offlinePersonnelService.js";
import { readOfflineStagedPayload } from "./offlineCaptureApplicationService.js";
import { findWalkInDuplicateCandidates } from "./walkInService.js";
import { compareOfflineLiveResume } from "./offlineLiveResumeService.js";
import { sameBillSnapshot } from "./offlineDomainReviewService.js";

const receiptSelect = { id: true, actionId: true, deviceId: true, ownerUserId: true, grantId: true,
  kind: true, capturedAt: true, receivedAt: true, updatedAt: true, appliedAt: true, resolvedAt: true,
  state: true, reasonCode: true, resolutionCode: true, canonicalPatientId: true,
  canonicalAppointmentId: true, canonicalQueueEntryId: true, canonicalPaymentId: true,
  grant: { select: { roleCode: true, doctorId: true } } };

const responsibleRole = (receipt) => receipt.kind === "patient.registration" ? "OPD_STAFF"
  : receipt.kind === "diagnosis.draft" || receipt.reasonCode === "OFFLINE_DOCTOR_NOTE_REQUIRED" ? "DOCTOR"
    : "DOCTOR_SECRETARY";
const when = (value) => value?.toISOString() ?? null;
const summary = (receipt) => ({ receiptId: receipt.id, actionId: receipt.actionId, deviceId: receipt.deviceId,
  kind: receipt.kind, state: receipt.state, reasonCode: receipt.reasonCode,
  resolutionCode: receipt.resolutionCode, responsibleRole: responsibleRole(receipt),
  capturedAt: when(receipt.capturedAt), receivedAt: when(receipt.receivedAt),
  updatedAt: when(receipt.updatedAt), appliedAt: when(receipt.appliedAt), resolvedAt: when(receipt.resolvedAt),
  canonical: { patientId: receipt.canonicalPatientId, appointmentId: receipt.canonicalAppointmentId,
    queueEntryId: receipt.canonicalQueueEntryId, paymentId: receipt.canonicalPaymentId } });

function scope(reviewer) {
  return { ownerUserId: reviewer.userId, grant: { roleCode: reviewer.role,
    ...(reviewer.doctorId ? { doctorId: reviewer.doctorId } : {}) } };
}

async function scopedReceipt(tx, reviewer, deviceId, actionId) {
  const receipt = await tx.offlineActionReceipt.findFirst({ where: { ...scope(reviewer), deviceId, actionId }, select: receiptSelect });
  if (!receipt) offlineFailure("OFFLINE_REVIEW_NOT_FOUND", "This offline review item is unavailable.", 404);
  return receipt;
}

async function currentPayment(tx, receipt, payload) {
  const billReceipt = payload.billActionId ? await tx.offlineActionReceipt.findUnique({ where: {
    deviceId_actionId: { deviceId: receipt.deviceId, actionId: payload.billActionId },
  }, select: { ownerUserId: true, grantId: true, state: true, canonicalPaymentId: true } }) : null;
  let paymentId = payload.existingPaymentId
    ?? (billReceipt?.ownerUserId === receipt.ownerUserId && billReceipt.grantId === receipt.grantId
      && ["APPLIED", "RESOLVED"].includes(billReceipt.state) ? billReceipt.canonicalPaymentId : null)
    ?? receipt.canonicalPaymentId;
  if (!paymentId && receipt.kind === "bill.draft") {
    let appointmentId = payload.appointmentId;
    if (payload.historyActionId) {
      const history = await tx.offlineActionReceipt.findUnique({ where: {
        deviceId_actionId: { deviceId: receipt.deviceId, actionId: payload.historyActionId },
      }, select: { kind: true, ownerUserId: true, grantId: true, state: true, canonicalAppointmentId: true } });
      appointmentId = history?.kind === "queue.history" && history.ownerUserId === receipt.ownerUserId
        && history.grantId === receipt.grantId && history.state === "APPLIED"
        && (!appointmentId || appointmentId === history.canonicalAppointmentId)
        ? history.canonicalAppointmentId : null;
    }
    if (appointmentId) paymentId = (await tx.paymentRecord.findUnique({ where: { appointmentId }, select: { id: true } }))?.id;
  }
  if (!paymentId) return null;
  const payment = await tx.paymentRecord.findUnique({ where: { id: paymentId },
    select: { id: true, appointmentId: true, billRevision: true, status: true, method: true, isPosted: true,
      subtotal: true, totalDiscount: true, doctorServicePriceRuleId: true,
      lineItems: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
      amountDue: true, amountPaid: true, updatedAt: true, externalReference: true, verifiedAt: true,
      verifiedById: true, gatewayOperationToken: true, gatewayOperationKind: true,
      gatewayOperationStartedAt: true, paymongoCheckoutSessionId: true, paymongoCheckoutUrl: true,
      paymongoCheckoutCreatedAt: true, paymongoPaymentId: true, paymongoPaymentIntentId: true,
      paymongoQrPaymentMethodId: true, paymongoStatus: true, paymongoWebhookEventId: true,
      paymongoQrGeneratedAt: true, paymongoQrExpiresAt: true,
      appointment: { select: { doctorId: true, status: true } } } });
  if (!payment || payment.appointment?.doctorId !== receipt.grant.doctorId) return null;
  const checkoutCount = await tx.paymentCheckoutSession.count({ where: { paymentId: payment.id } });
  return { id: payment.id, appointmentId: payment.appointmentId, appointmentStatus: payment.appointment.status,
    billRevision: payment.billRevision, status: payment.status, method: payment.method, isPosted: payment.isPosted,
    amountDue: payment.amountDue.toFixed(2), amountPaid: payment.amountPaid.toFixed(2),
    updatedAt: when(payment.updatedAt), externalReference: payment.externalReference,
    verifiedAt: when(payment.verifiedAt), verified: Boolean(payment.verifiedAt && payment.verifiedById),
    matchesCapturedBill: receipt.kind === "cash.capture" ? sameBillSnapshot(payment, payload.snapshot) : null,
    hasGatewayActivity: Boolean(payment.gatewayOperationToken || payment.gatewayOperationKind
      || payment.gatewayOperationStartedAt || payment.paymongoCheckoutSessionId || payment.paymongoCheckoutUrl
      || payment.paymongoCheckoutCreatedAt || payment.paymongoPaymentId || payment.paymongoPaymentIntentId
      || payment.paymongoQrPaymentMethodId || payment.paymongoStatus || payment.paymongoWebhookEventId
      || payment.paymongoQrGeneratedAt || payment.paymongoQrExpiresAt || checkoutCount) };
}

async function detailFor(tx, receipt) {
  const payload = await readOfflineStagedPayload(tx, receipt);
  if (receipt.kind === "patient.registration") {
    const candidates = receipt.state === "NEEDS_REVIEW" && receipt.reasonCode === "OFFLINE_REGISTRATION_DUPLICATE"
      ? await findWalkInDuplicateCandidates(tx, payload.patient) : [];
    return { original: { patient: payload.patient }, current: { candidates: candidates.map((candidate) => ({
      patientId: candidate.id, name: [candidate.firstName, candidate.middleName, candidate.lastName, candidate.suffix].filter(Boolean).join(" "),
      dateOfBirth: candidate.dateOfBirth.toISOString().slice(0, 10), contactNumberSuffix: candidate.contactNumber.slice(-4),
    })) } };
  }
  if (receipt.kind === "cash.capture") return { original: { doctorId: payload.doctorId,
    existingPaymentId: payload.existingPaymentId, billActionId: payload.billActionId,
    billRevision: payload.billRevision, snapshot: payload.snapshot,
    amountCollectedCentavos: payload.amountCollectedCentavos, method: payload.method,
    paperReceiptReference: payload.paperReceiptReference, collectedAt: payload.collectedAt },
  current: { payment: await currentPayment(tx, receipt, payload) } };
  if (receipt.kind === "bill.draft") return { original: payload, current: {
    payment: await currentPayment(tx, receipt, payload) } };
  if (receipt.kind === "diagnosis.draft") {
    const appointment = await tx.appointment.findUnique({ where: { id: payload.appointmentId },
      select: { id: true, doctorId: true, status: true, diagnosis: true, updatedAt: true } });
    return { original: payload, current: appointment?.doctorId === receipt.grant.doctorId
      ? { appointmentId: appointment.id, status: appointment.status, diagnosis: appointment.diagnosis,
        updatedAt: when(appointment.updatedAt) } : null };
  }
  const visit = payload.appointmentId ? await tx.appointment.findUnique({ where: { id: payload.appointmentId },
    select: { id: true, doctorId: true, status: true, updatedAt: true,
      queue: { select: { id: true, queueNumber: true, status: true, updatedAt: true } } } }) : null;
  let proposal = null;
  if (receipt.state === "WAITING_DEPENDENCY" && payload.events?.at(-1)?.type !== "FINISHED") {
    try { proposal = await compareOfflineLiveResume(tx, receipt.id, receipt.ownerUserId); }
    catch { proposal = { state: "NEEDS_REVIEW", reasonCode: "OFFLINE_LIVE_AUTHORITY_CHANGED" }; }
  }
  return { original: { localConsultationId: payload.localConsultationId, revision: payload.revision,
    patientId: payload.patientId, appointmentId: payload.appointmentId, queueEntryId: payload.queueEntryId,
    provisionalLabel: payload.provisionalLabel, events: payload.events },
  current: { visit: visit?.doctorId === receipt.grant.doctorId ? {
    id: visit.id, status: visit.status, updatedAt: when(visit.updatedAt), queue: visit.queue
      ? { id: visit.queue.id, queueNumber: visit.queue.queueNumber, status: visit.queue.status,
        updatedAt: when(visit.queue.updatedAt) } : null } : null, proposal } };
}

export function createOfflineReviewService({ database, clock = () => new Date() }) {
  return {
    async list(auth, rawQuery = {}) {
      const query = offlineReviewQuerySchema.parse(rawQuery);
      return database.$transaction(async (tx) => {
        const reviewer = await authorizeOfflinePersonnel(tx, auth, clock());
        const where = { ...scope(reviewer), ...(query.state ? { state: query.state } : {}) };
        if (query.cursor) {
          const cursor = await tx.offlineActionReceipt.findFirst({ where: { ...where, id: query.cursor }, select: { id: true } });
          if (!cursor) offlineFailure("OFFLINE_REVIEW_NOT_FOUND", "This review page is unavailable.", 404);
        }
        const rows = await tx.offlineActionReceipt.findMany({ where, select: receiptSelect,
          orderBy: [{ receivedAt: "desc" }, { id: "desc" }], take: query.limit + 1,
          ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}) });
        const page = rows.slice(0, query.limit);
        const cash = await tx.offlineCashCapture.aggregate({ where: { receipt: { is: {
          ...scope(reviewer), state: { in: ["RECEIVED", "WAITING_DEPENDENCY", "NEEDS_REVIEW"] },
        } } }, _count: { receiptId: true }, _sum: { amountCollectedCentavos: true } });
        return { items: page.map(summary), nextCursor: rows.length > query.limit ? page.at(-1).id : null,
          pendingCash: { count: cash._count.receiptId, amountCentavos: cash._sum.amountCollectedCentavos ?? 0 } };
      });
    },
    async detail(auth, { deviceId, actionId }) {
      return database.$transaction(async (tx) => {
        const reviewer = await authorizeOfflinePersonnel(tx, auth, clock());
        const receipt = await scopedReceipt(tx, reviewer, deviceId, actionId);
        const detail = await detailFor(tx, receipt);
        return { ...summary(receipt), ...detail };
      });
    },
  };
}
