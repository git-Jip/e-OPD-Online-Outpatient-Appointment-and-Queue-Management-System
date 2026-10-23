import { canonical, hash } from "../lan/security/envelopes.js";
import { minimalGatewayFinancial } from "./gatewayEvidence.js";
import { clinicWriterContext } from "./writerContext.js";
import { pausedClinic } from "./authority.js";

const uuid = value => typeof value === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const idempotencyHash = key => hash(canonical(["HOSTED_CHECKOUT_IDEMPOTENCY", key]));
export function checkoutRecoveryBinding(path, options, actorUserId) {
  if (path !== "/checkout_sessions" || options.method !== "POST") return null;
  const body = JSON.parse(options.body), metadata = body?.data?.attributes?.metadata;
  const key = options.headers?.["Idempotency-Key"];
  if (!uuid(metadata?.payment_record_id) || !uuid(metadata?.checkout_history_id) || !uuid(actorUserId) ||
    typeof key !== "string" || !key || key.length > 200) return null;
  return { version: 1, kind: "HOSTED_CHECKOUT_CREATE", paymentId: metadata.payment_record_id,
    checkoutId: metadata.checkout_history_id, actorUserId, idempotencyHash: idempotencyHash(key),
    requestHash: hash(canonical(minimalGatewayFinancial(body))) };
}

function matchesCheckout(binding, checkout) {
  const metadata = checkout?.requestPayload?.data?.attributes?.metadata;
  return binding?.version === 1 && binding.kind === "HOSTED_CHECKOUT_CREATE" && checkout?.id === binding.checkoutId &&
    checkout.paymentId === binding.paymentId && metadata?.payment_record_id === checkout.paymentId && metadata.checkout_history_id === checkout.id &&
    checkout.idempotencyKey && idempotencyHash(checkout.idempotencyKey) === binding.idempotencyHash &&
    hash(canonical(minimalGatewayFinancial(checkout.requestPayload))) === binding.requestHash;
}
const sameBinding = (a, b) => a?.version === b.version && a?.kind === b.kind &&
  ["checkoutId", "paymentId", "idempotencyHash", "requestHash"].every(key => a[key] === b[key]);
const resultSession = result => result?.result?.data?.data?.id;
const rejected = result => result?.outcome === "FAILED" && Number.isInteger(result.result?.status) &&
  result.result.status >= 400 && result.result.status < 500 && ![408, 409, 429].includes(result.result.status);

async function admission(tx, expected) {
  const [owner] = await tx.$queryRaw`SELECT pg_current_xact_id()::text AS xid, current_setting('eopd.lan_intents',true) AS intents`;
  const ids = JSON.parse(owner.intents || "[]");
  if (!Array.isArray(ids) || !ids.length || ids.some(id => !uuid(id))) throw pausedClinic("Checkout recovery requires its owning canonical transaction.");
  const intents = await tx.lanWriteIntent.findMany({ where: { id: { in: ids } } });
  const scopes = [...new Set(intents.map(row => row.scopeId))].sort();
  if (intents.length !== ids.length || intents.some(row => !["ACKNOWLEDGED", "COMMITTED"].includes(row.state) ||
    !row.hasDomainWrites || row.ownerXid !== owner.xid) || expected && (canonical([...ids].sort()) !== canonical(expected.intentIds) ||
      canonical(scopes) !== canonical(expected.scopeIds) || intents.some(row => row.payloadHash !== expected.payloadHash))) {
    throw pausedClinic("Checkout recovery does not own these canonical changes.");
  }
  return { intentIds: [...ids].sort(), scopeIds: scopes };
}

async function recover(tx, evidence, binding, proof, actorUserId, sealedOwner) {
  const checkout = await tx.paymentCheckoutSession.findUnique({ where: { id: binding.checkoutId }, include: { payment: true } });
  if (!matchesCheckout(binding, checkout)) return;
  const reviewed = proof.mode === "REVIEWED" && checkout.reconciliationStatus === "REVIEWED" && checkout.reviewedAt &&
    checkout.reviewedById === actorUserId && ["EXPIRED", "PAID_EXCEPTION"].includes(checkout.lifecycle) && checkout.gatewaySessionId;
  const attached = proof.mode === "IDEMPOTENT_RESPONSE" && proof.sessionId && proof.sessionId === checkout.gatewaySessionId &&
    ["CREATED", "ACTIVE", "PAID", "PAID_EXCEPTION", "EXPIRED"].includes(checkout.lifecycle);
  const failed = proof.mode === "DEFINITE_REJECTION" && checkout.lifecycle === "FAILED" && !checkout.gatewaySessionId && !checkout.payment.gatewayOperationToken;
  if (!reviewed && !attached && !failed) return;
  const owner = sealedOwner ?? await admission(tx, proof.admission);
  const candidates = await tx.lanGatewayEvidence.findMany({ where: { paymentId: binding.paymentId,
    sourceKind: { in: ["OUTBOUND_REQUEST", "OUTBOUND_RESULT"] }, scopeIds: { equals: owner.scopeIds } },
  orderBy: { createdAt: "asc" }, take: 201, include: { application: true } });
  if (candidates.length > 200) throw pausedClinic("Checkout recovery evidence exceeds its supported bound.");
  const requests = candidates.filter(row => row.sourceKind === "OUTBOUND_REQUEST" && row.application.state !== "APPLIED");
  for (const request of requests) {
    const original = await evidence.load(request.id);
    if (!sameBinding(original.recovery, binding) || !uuid(original.attemptId) || original.path !== "/checkout_sessions" || original.method !== "POST" ||
      hash(canonical(original.body)) !== binding.requestHash || request.sourceId !== hash(canonical(["OUTBOUND_REQUEST", original.attemptId])) ||
      canonical(original.admission?.scopeIds) !== canonical(owner.scopeIds)) continue;
    const sourceId = hash(canonical(["OUTBOUND_RESULT", original.attemptId]));
    const variants = candidates.filter(row => row.sourceKind === "OUTBOUND_RESULT" && row.sourceId === sourceId);
    if (variants.length !== 1 || await tx.lanGatewayEvidence.count({ where: { sourceKind: request.sourceKind, sourceId: request.sourceId } }) !== 1) continue;
    const response = variants[0], outcome = await evidence.load(response.id);
    if (outcome.requestId !== request.id || outcome.requestHash !== request.contentHash || !sameBinding(outcome.recovery, binding) ||
      canonical(outcome.admission) !== canonical(original.admission) || !["UNCERTAIN", "SUCCEEDED", "FAILED"].includes(outcome.outcome) ||
      outcome.outcome === "SUCCEEDED" && resultSession(outcome) !== checkout.gatewaySessionId ||
      failed && (!rejected(outcome) || request.id !== proof.requestId)) continue;
    for (const row of [request, response].sort((a, b) => a.sourceId.localeCompare(b.sourceId))) await evidence.applied(tx, row.id);
    await tx.auditTrail.create({ data: { actorUserId, action: "LAN_OUTBOUND_CHECKOUT_RECOVERED", entityType: "PAYMENT", entityId: checkout.paymentId,
      newValues: { checkoutHistoryId: checkout.id, gatewaySessionId: checkout.gatewaySessionId, mode: proof.mode,
        requestId: request.id, requestHash: request.contentHash, resultId: response.id, resultHash: response.contentHash, intentIds: owner.intentIds } } });
  }
}

export async function recoverCompletedCheckoutPairs(tx, evidence, pairs, expected) {
  for (const pair of pairs ?? []) {
    const rows = await tx.lanGatewayEvidence.findMany({ where: { id: { in: [pair.requestId, pair.resultId] } } });
    const original = rows.find(row => row.id === pair.requestId), outcome = rows.find(row => row.id === pair.resultId);
    if (!original || !outcome || original.sourceKind !== "OUTBOUND_REQUEST" || outcome.sourceKind !== "OUTBOUND_RESULT" ||
      original.contentHash !== pair.requestHash || outcome.contentHash !== pair.resultHash ||
      original.sourceId !== hash(canonical(["OUTBOUND_REQUEST", pair.sourceId])) || outcome.sourceId !== hash(canonical(["OUTBOUND_RESULT", pair.sourceId])) ||
      canonical(original.scopeIds) !== canonical(expected.scopeIds) || canonical(outcome.scopeIds) !== canonical(expected.scopeIds)) throw pausedClinic("Checkout recovery evidence changed.");
    const request = await evidence.load(pair.requestId), result = await evidence.load(pair.resultId);
    if (!request.recovery) continue;
    if (result.requestId !== pair.requestId || result.requestHash !== pair.requestHash || !sameBinding(result.recovery, request.recovery) ||
      canonical(request.admission) !== canonical(result.admission) || request.admission.payloadHash !== expected.payloadHash ||
      canonical(request.admission.scopeIds) !== canonical(expected.scopeIds)) throw pausedClinic("Checkout recovery proof changed.");
    const mode = result.outcome === "SUCCEEDED" ? "IDEMPOTENT_RESPONSE" : rejected(result) ? "DEFINITE_REJECTION" : null;
    if (!mode) continue;
    await recover(tx, evidence, request.recovery, { mode, sessionId: resultSession(result), requestId: pair.requestId, admission: expected }, request.recovery.actorUserId);
  }
}

export async function recoverReviewedCheckout(tx, checkoutId, actorUserId) {
  const ctx = clinicWriterContext.getStore();
  if (!ctx?.transaction || ctx.transaction !== tx || !ctx.runtime?.evidence) return;
  const checkout = await tx.paymentCheckoutSession.findUnique({ where: { id: checkoutId } });
  if (!checkout?.requestPayload || !checkout.idempotencyKey) return;
  const binding = checkoutRecoveryBinding("/checkout_sessions", { method: "POST", body: JSON.stringify(checkout.requestPayload),
    headers: { "Idempotency-Key": checkout.idempotencyKey } }, actorUserId);
  if (binding) await recover(tx, ctx.runtime.evidence, binding, { mode: "REVIEWED" }, actorUserId);
}

// Sealed reconciliation has no ordinary cloud intent. Its exact, attributable
// metadata-only provider resolution is the admission, in the same transaction.
export async function recoverProviderReviewedCheckout(tx, evidence, resolutionId, scope, actorUserId) {
  const resolution = await tx.lanProviderResolution.findUnique({ where: { id: resolutionId } });
  const [owner] = await tx.$queryRaw`SELECT pg_current_xact_id()::text AS xid`;
  if (!resolution?.afterHash || resolution.ownerXid !== owner.xid || resolution.actorUserId !== actorUserId) return;
  const [valid] = await tx.$queryRaw`SELECT EXISTS(SELECT 1 FROM "LanProviderResolution" r
    JOIN "LanGatewayEvidence" e ON e.id=r."evidenceId" JOIN "LanGatewayApplication" a ON a."evidenceId"=e.id
    JOIN "PaymentCheckoutSession" c ON c.id=r."checkoutId" JOIN "LanClinicScope" s ON s.id=${scope.id}::uuid
    JOIN "LanScopeFence" f ON f."scopeId"=s.id JOIN "LanServer" server ON server.id=s."serverId"
    WHERE r.id=${resolutionId}::uuid AND e."sourceKind"='WEBHOOK' AND e."scopeIds"=jsonb_build_array(s.id::text)
    AND a.state='APPLIED' AND c."paymentId"=e."paymentId" AND s.epoch=${scope.epoch}::bigint
    AND s.state IN ('RECONCILING','HANDOVER') AND f.epoch=s.epoch AND f."desiredState"=s.state::text AND server."revokedAt" IS NULL
    AND r."afterHash"=encode(sha256(convert_to(to_jsonb(c)::text,'UTF8')),'hex')) AS matched`;
  if (!valid.matched) throw pausedClinic("Exact sealed checkout review is required.");
  const checkout = await tx.paymentCheckoutSession.findUniqueOrThrow({ where: { id: resolution.checkoutId } });
  if (!checkout.requestPayload || !checkout.idempotencyKey) return;
  const binding = checkoutRecoveryBinding("/checkout_sessions", { method: "POST", body: JSON.stringify(checkout.requestPayload),
    headers: { "Idempotency-Key": checkout.idempotencyKey } }, actorUserId);
  if (binding) await recover(tx, evidence, binding, { mode: "REVIEWED" }, actorUserId, { scopeIds: [scope.id], intentIds: [] });
}
