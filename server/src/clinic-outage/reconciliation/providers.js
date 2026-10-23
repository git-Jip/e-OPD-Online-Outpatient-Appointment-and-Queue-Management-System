import { z } from "zod";
import { canonical, hash } from "../../lan/security/envelopes.js";
import { createGatewayEvidence } from "../gatewayEvidence.js";
import { applicationConflict } from "../application/context.js";
import { recoverProviderReviewedCheckout } from "../gatewayRecovery.js";

const decisionSchema = z.object({ decisionId: z.string().uuid(), checkoutId: z.string().uuid(), evidenceHash: z.string().regex(/^[a-f0-9]{64}$/),
  reason: z.string().trim().min(5).max(500), confirmed: z.literal(true), reviewPending: z.literal(true).optional(),
  checkoutHash: z.string().regex(/^[a-f0-9]{64}$/).optional(), externalReviewConfirmed: z.literal(true).optional() }).strict()
  .refine(d => Boolean(d.reviewPending) === Boolean(d.checkoutHash) && Boolean(d.reviewPending) === Boolean(d.externalReviewConfirmed));

// A signed webhook may supply the missing event identity for an already known
// paid exception. Unknown outcomes and ordinary active checkouts remain held.
function pendingMatches(checkout, event, evidence) {
  return checkout?.reconciliationStatus === "PENDING" && checkout.lifecycle === "PAID_EXCEPTION" &&
    checkout.reconciliationReason && checkout.reconciliationReason !== "CHECKOUT_OUTCOME_UNCERTAIN" && !checkout.reviewedAt && !checkout.reviewedById &&
    event?.eventType === "checkout_session.payment.paid" && event.eventId && hash(canonical(["WEBHOOK", event.eventId])) === evidence.sourceId &&
    checkout.gatewaySessionId && event.checkoutSessionId === checkout.gatewaySessionId &&
    (!checkout.gatewayEventId || checkout.gatewayEventId === event.eventId) && checkout.gatewayPaymentId && event.payment?.id === checkout.gatewayPaymentId &&
    event.paymentAttributes?.status === "paid" && Number.isSafeInteger(event.paymentAttributes.amount) && event.paymentAttributes.amount > 0 &&
    checkout.paidAmountCentavos === event.paymentAttributes.amount && checkout.paidCurrency === "PHP" && event.paymentAttributes.currency === "PHP";
}
async function checkoutHash(tx, id, patch = null) {
  const [row] = await tx.$queryRaw`SELECT encode(sha256(convert_to(to_jsonb(c)::text,'UTF8')),'hex') AS before,
    encode(sha256(convert_to(to_jsonb(jsonb_populate_record(NULL::"PaymentCheckoutSession",to_jsonb(c)||${JSON.stringify(patch ?? {})}::jsonb))::text,'UTF8')),'hex') AS after
    FROM "PaymentCheckoutSession" c WHERE id=${id}::uuid`;
  return row;
}
export async function providerReview(tx, scope, role, id, storage, input, actor) {
  if (role !== "DOCTOR_SECRETARY") throw applicationConflict("The assigned secretary must review payment evidence.", 403);
  const evidence = await tx.lanGatewayEvidence.findUniqueOrThrow({ where: { id: z.string().uuid().parse(id) }, include: { application: true, resolution: true } });
  if (evidence.scopeIds.length && !evidence.scopeIds.includes(scope.id)) throw applicationConflict("Provider evidence belongs to another clinic.", 403);
  if (!evidence.scopeIds.length && !evidence.paymentId) throw applicationConflict("Unassigned provider evidence requires financial investigation before clinic handover.", 403);
  if (evidence.paymentId && !await tx.paymentRecord.count({ where: { id: evidence.paymentId, appointment: { doctorId: scope.doctorId, appointmentDate: scope.clinicDate } } })) throw applicationConflict("Provider payment belongs to another clinic.", 403);
  const detail = { evidenceId: id, evidenceHash: evidence.contentHash, state: evidence.application.state,
    original: await createGatewayEvidence({ database: tx, storage }).load(id), resolution: evidence.resolution };
  if (!input) {
    const candidates = evidence.paymentId && evidence.sourceKind === "WEBHOOK" ? await tx.paymentCheckoutSession.findMany({ where: { paymentId: evidence.paymentId,
      reconciliationStatus: { in: ["PENDING", "REVIEWED"] } } }) : [];
    const unique = await tx.lanGatewayEvidence.count({ where: { sourceKind: evidence.sourceKind, sourceId: evidence.sourceId } }) === 1;
    const pending = unique && evidence.scopeIds.length === 1 && evidence.scopeIds[0] === scope.id && !evidence.resolution
      ? candidates.filter(c => pendingMatches(c, detail.original.event, evidence)) : [];
    return { ...detail, reviewedCheckouts: candidates.filter(c => c.reconciliationStatus === "REVIEWED" && c.reviewedAt && c.reviewedById && c.gatewayEventId && hash(canonical(["WEBHOOK", c.gatewayEventId])) === evidence.sourceId)
      .map(c => ({ id: c.id, reviewedAt: c.reviewedAt, paidAmountCentavos: c.paidAmountCentavos, paidCurrency: c.paidCurrency, note: c.reviewNote })),
      pendingCheckouts: await Promise.all(pending.map(async c => ({ id: c.id, checkoutHash: (await checkoutHash(tx, c.id)).before,
        paidAmountCentavos: c.paidAmountCentavos, paidCurrency: c.paidCurrency, reason: c.reconciliationReason }))) };
  }
  const decision = decisionSchema.parse(input), resolutionHash = hash(canonical({ evidenceId: id, ...decision }));
  const prior = await tx.lanProviderResolution.findUnique({ where: { id: decision.decisionId } });
  if (prior) {
    if (prior.evidenceId !== id || prior.actorUserId !== actor.userId || prior.evidenceHash !== resolutionHash) throw applicationConflict("Provider review identity changed.");
    return { state: "RESOLVED" };
  }
  const checkout = await tx.paymentCheckoutSession.findUnique({ where: { id: decision.checkoutId }, include: { payment: { include: { appointment: true } } } });
  if (evidence.resolution || decision.evidenceHash !== evidence.contentHash || evidence.sourceKind !== "WEBHOOK" ||
    await tx.lanGatewayEvidence.count({ where: { sourceKind: evidence.sourceKind, sourceId: evidence.sourceId } }) !== 1 ||
    !checkout || checkout.paymentId !== evidence.paymentId || checkout.payment.appointment?.doctorId !== scope.doctorId || +checkout.payment.appointment.appointmentDate !== +scope.clinicDate ||
    (decision.reviewPending ? evidence.scopeIds.length !== 1 || evidence.scopeIds[0] !== scope.id || !pendingMatches(checkout, detail.original.event, evidence)
      : checkout.reconciliationStatus !== "REVIEWED" || !checkout.reviewedAt || !checkout.reviewedById || !checkout.gatewayEventId ||
        hash(canonical(["WEBHOOK", checkout.gatewayEventId])) !== evidence.sourceId)) throw applicationConflict("An exact reviewed or verifiable pending checkout is required. Uncertain provider evidence stays paused.");
  const createdAt = new Date();
  const patch = decision.reviewPending ? { reconciliationStatus: "REVIEWED", reviewNote: decision.reason, reviewedById: actor.userId, reviewedAt: createdAt, updatedAt: createdAt } : null;
  const hashes = patch ? await checkoutHash(tx, checkout.id, patch) : null;
  if (hashes && hashes.before !== decision.checkoutHash) throw applicationConflict("The checkout evidence changed. Reload before reviewing it.");
  await tx.lanProviderResolution.create({ data: { id: decision.decisionId, evidenceId: id, actorUserId: actor.userId, checkoutId: checkout.id,
    evidenceHash: resolutionHash, reason: decision.reason, createdAt, ...(hashes ? { beforeHash: hashes.before, afterHash: hashes.after } : {}) } });
  if (patch) await tx.paymentCheckoutSession.update({ where: { id: checkout.id }, data: patch });
  await tx.lanGatewayApplication.update({ where: { evidenceId: id }, data: { state: "APPLIED" } });
  if (patch) await recoverProviderReviewedCheckout(tx, createGatewayEvidence({ database: tx, storage }), decision.decisionId, scope, actor.userId);
  await tx.auditTrail.create({ data: { actorUserId: actor.userId, action: "LAN_PROVIDER_REVIEW_LINKED", entityType: "LAN_GATEWAY_EVIDENCE", entityId: id,
    newValues: { decisionId: decision.decisionId, checkoutId: checkout.id, reason: decision.reason, originalHash: evidence.contentHash, resolutionHash,
      ...(patch ? { checkoutReviewRecorded: true, beforeHash: hashes.before, afterHash: hashes.after } : {}) } } });
  return { state: "RESOLVED" };
}
