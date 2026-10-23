import { randomUUID } from "node:crypto";
import { clinicWriterContext, holdClinicAdmission } from "./writerContext.js";
import { minimalGatewayFinancial } from "./gatewayEvidence.js";
import { checkoutRecoveryBinding } from "./gatewayRecovery.js";

export async function retainedGatewayCall(path, options, call, actorUserId) {
  const ctx = clinicWriterContext.getStore();
  if (!ctx) return call();
  await holdClinicAdmission();
  // These exact retrieval endpoints do not create, attach, cancel or expire a
  // provider payment. Admission still pauses them during local ownership; an
  // unchanged status read must not become an unresolved external mutation.
  // Existing active/uncertain payment rows and incoming webhooks retain their
  // independent financial eligibility checks and durable evidence.
  if ((options.method ?? "GET") === "GET" && options.body == null &&
      /^\/(?:payment_intents|checkout_sessions)\/[A-Za-z0-9_-]+$/.test(path)) return call();
  const evidence = ctx.runtime.evidence, sourceId = randomUUID();
  if (!evidence) throw new Error("Prepared gateway calls require durable evidence storage.");
  const admission = { intentIds: [...ctx.held.ids].sort(), scopeIds: [...ctx.held.scopeIds], payloadHash: ctx.held.payloadHash };
  const recovery = checkoutRecoveryBinding(path, options, actorUserId), paymentId = recovery?.paymentId ?? null;
  const payload = { path, method: options.method ?? "GET", body: options.body ? minimalGatewayFinancial(JSON.parse(options.body)) : null, admission,
    ...(recovery ? { recovery, attemptId: sourceId } : {}) };
  const request = await evidence.stage({ sourceKind: "OUTBOUND_REQUEST", sourceId, paymentId, eventpayload: payload, scopeIds: ctx.scopeIds });
  await evidence.markReview(request.id);
  await holdClinicAdmission(); // Recheck after durable storage and before external effects.
  try {
    const result = await call();
    const outcome = result?.ok === false ? "FAILED" : "SUCCEEDED";
    const response = await evidence.stage({ sourceKind: "OUTBOUND_RESULT", sourceId, paymentId,
      eventpayload: { requestId: request.id, requestHash: request.contentHash, admission, outcome, result: minimalGatewayFinancial(result), ...(recovery ? { recovery } : {}) }, scopeIds: admission.scopeIds });
    await evidence.markReview(response.id);
    if (outcome === "SUCCEEDED") (ctx.gatewayPairs ??= []).push({ ...admission, sourceId,
      requestId: request.id, requestHash: request.contentHash, resultId: response.id, resultHash: response.contentHash });
    if (recovery) (ctx.checkoutRecoveryPairs ??= []).push({ ...admission, sourceId,
      requestId: request.id, requestHash: request.contentHash, resultId: response.id, resultHash: response.contentHash });
    return result;
  } catch (error) {
    const response = await evidence.stage({ sourceKind: "OUTBOUND_RESULT", sourceId, paymentId,
      eventpayload: { requestId: request.id, requestHash: request.contentHash, admission, outcome: "UNCERTAIN", statusCode: Number.isInteger(error.statusCode) ? error.statusCode : null,
        ...(recovery ? { recovery } : {}) }, scopeIds: admission.scopeIds });
    await evidence.markReview(response.id);
    throw error;
  }
}
