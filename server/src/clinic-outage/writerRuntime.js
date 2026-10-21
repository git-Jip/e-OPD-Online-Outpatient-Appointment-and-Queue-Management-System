import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { createCloudAuthority, pausedClinic } from "./authority.js";
import { writerBarrier } from "./barrier.js";
import { canonical, hash } from "../lan/security/envelopes.js";
import { recoverCompletedCheckoutPairs } from "./gatewayRecovery.js";

async function completeGatewayPairs(tx, evidence, ids, completion) {
  const pairs = completion?.gatewayPairs ?? [];
  if (!pairs.length) return;
  if (!evidence) throw pausedClinic("Gateway completion requires retained evidence.");
  const intents = await tx.lanWriteIntent.findMany({ where: { id: { in: ids } } });
  const [owner] = await tx.$queryRaw`SELECT pg_current_xact_id()::text AS xid`;
  const scopeIds = [...new Set(intents.map(row => row.scopeId))].sort(), intentIds = [...ids].sort();
  if (intents.length !== ids.length || canonical(scopeIds) !== canonical(completion.scopeIds) ||
    intents.some(row => row.state !== "ACKNOWLEDGED" || !row.hasDomainWrites || row.ownerXid !== owner.xid || row.payloadHash !== completion.payloadHash)) throw pausedClinic("Gateway completion does not own this canonical transaction.");
  for (const pair of pairs) {
    const admission = { intentIds, scopeIds, payloadHash: completion.payloadHash };
    if (canonical({ intentIds: pair.intentIds, scopeIds: pair.scopeIds, payloadHash: pair.payloadHash }) !== canonical(admission)) throw pausedClinic("Gateway admission identity changed.");
    const rows = await tx.lanGatewayEvidence.findMany({ where: { id: { in: [pair.requestId, pair.resultId] } } });
    const request = rows.find(row => row.id === pair.requestId), response = rows.find(row => row.id === pair.resultId);
    if (!request || !response || request.sourceKind !== "OUTBOUND_REQUEST" || response.sourceKind !== "OUTBOUND_RESULT" ||
      request.sourceId !== hash(canonical(["OUTBOUND_REQUEST", pair.sourceId])) || response.sourceId !== hash(canonical(["OUTBOUND_RESULT", pair.sourceId])) ||
      request.contentHash !== pair.requestHash || response.contentHash !== pair.resultHash ||
      canonical(request.scopeIds) !== canonical(scopeIds) || canonical(response.scopeIds) !== canonical(scopeIds)) throw pausedClinic("Gateway completion evidence changed.");
    const original = await evidence.load(request.id), result = await evidence.load(response.id);
    if (canonical(original.admission) !== canonical(admission) || canonical(result.admission) !== canonical(admission) ||
      result.requestId !== request.id || result.requestHash !== request.contentHash || result.outcome !== "SUCCEEDED" || !Object.hasOwn(result, "result")) throw pausedClinic("Gateway result is incomplete or uncertain.");
    // applied() takes the existing source/application locks, so conflicting
    // variants racing this RR transaction force rollback rather than clearing it.
    for (const row of [...rows].sort((a, b) => a.sourceId.localeCompare(b.sourceId))) await evidence.applied(tx, row.id);
  }
}

export function createCloudWriterRuntime({ database, signer, buildSnapshot, waitMs = 4000, monotonic = () => performance.now() }) {
  const authority = createCloudAuthority({ database, signer, buildSnapshot, globalGuard: writerBarrier });
  const abort = ids => Promise.all(ids.map(id => authority.recoverAbort(id)));
  return {
    authority, abort,
    async begin(scopeIds, payloadHash) {
      const requests = [...scopeIds].sort().map(scopeId => ({ scopeId, intentId: randomUUID() }));
      await authority.reserve(requests, payloadHash);
      const ids = requests.map(row => row.intentId), start = monotonic();
      try {
        // The appliance polls signed control messages. No database row lock is
        // retained while its durable BLOCKED_ACK travels over the network.
        while (monotonic() - start < waitMs) {
          const rows = await database.lanWriteIntent.findMany({ where: { id: { in: ids } } });
          if (rows.length !== ids.length || rows.some(row => !["RESERVED", "ACKNOWLEDGED"].includes(row.state))) throw pausedClinic("Clinic admission changed.");
          if (rows.every(row => row.state === "ACKNOWLEDGED")) return ids;
          await delay(40);
        }
        throw pausedClinic("The designated clinic server could not confirm exclusive ownership. Retry after it reconnects.");
      } catch (error) { await abort(ids); throw error; }
    },
    claim: (tx, ids, payloadHash) => authority.claim(tx, ids, payloadHash),
    async complete(tx, ids, completion) {
      await completeGatewayPairs(tx, this.evidence, ids, completion);
      if (completion?.checkoutRecoveryPairs?.length) await recoverCompletedCheckoutPairs(tx, this.evidence, completion.checkoutRecoveryPairs,
        { intentIds: [...ids].sort(), scopeIds: completion.scopeIds, payloadHash: completion.payloadHash });
      // Snapshot the terminal financial eligibility after its evidence outcomes
      // are resolved in this same transaction, so the feed is not one step stale.
      return authority.complete(tx, ids);
    },
  };
}
