import { performance } from "node:perf_hooks";
import { canonical, hash, randomSecret, verifyEnvelope } from "../security/envelopes.js";
import { signedControl, intentSchema } from "../../clinic-outage/authorityProtocol.js";
import { controlHeadSchema } from "../../clinic-outage/controlProtocol.js";
import { createReachability } from "./reachability.js";

export function createOutageSupervisor({ database, identity, cloudKeys, clock, bootId, coverageHash, lifecycle, takeover, invalidate, feed, exchange, handover,
  isAlive, monotonic = () => performance.now(), wall = Date.now }) {
  const observers = new Map(), running = new Set(), backoff = new Map();
  let closed = false, timer;
  const proof = (kind, scope, extra = {}) => signedControl({ kind, issuer: identity.id, audience: "eopd-cloud", serverId: identity.id,
    scopeId: scope.id, epoch: String(scope.epoch), checkpoint: String(scope.checkpoint), bootId, requestNonce: randomSecret(), ...extra }, identity.signer, wall());
  async function refreshFeed(expected, scope) {
    await feed.pause(expected);
    const requestNonce = randomSecret(), from = String(scope.checkpoint), issuedAt = Math.floor(clock.now().latest);
    const feedProof = signedControl({ kind: "CHECKPOINT_FEED_REQUEST", issuer: identity.id, audience: "eopd-cloud", serverId: identity.id,
      scopeId: scope.id, epoch: String(scope.epoch), from, requestNonce }, identity.signer, issuedAt);
    await feed.apply(await exchange("checkpoints/read", { proof: feedProof }), { ...expected, from, requestNonce });
  }
  async function tick(expected) {
    if (closed || running.has(expected.scopeId)) return;
    running.add(expected.scopeId);
    const observer = observers.get(expected.scopeId) ?? createReachability({ monotonic }); observers.set(expected.scopeId, observer);
    const defer = () => {
      const delay = Math.min(30000, (backoff.get(expected.scopeId)?.delay ?? 1000) * 2);
      backoff.set(expected.scopeId, { delay, until: monotonic() + delay });
    };
    let scope;
    try {
      if (!isAlive()) throw new Error("LOCAL_DATABASE_UNAVAILABLE");
      if (handover && await handover.advance(expected)) return;
      scope = await lifecycle.ensure(expected);
      const request = proof("CONTROL_READ", scope), start = monotonic();
      let response;
      try { response = await exchange("control/read", { proof: request }); }
      catch (error) {
        if (clock.now().latest >= +scope.expiresAt) throw new Error("LOCAL_ACCESS_EXPIRED", { cause: error });
        const decision = observer.observe(error.code === "CLOUD_TRANSPORT_UNAVAILABLE" ? "TRANSPORT" : "REJECTED");
        if (decision === "OUTAGE") {
          clock.now(); if (!isAlive() || closed) throw new Error("LOCAL_DATABASE_UNAVAILABLE", { cause: error });
          if (scope.state === "READY") await takeover.takeover(expected);
          else if (scope.state !== "LOCAL") await lifecycle.pause(expected, "EXCLUSIVE_STANDBY_NOT_READY");
        } else if (decision === "PAUSED") { defer(); await lifecycle.pause(expected, "CLOUD_IDENTITY_OR_CONNECTIVITY_UNVERIFIED"); }
        return;
      }
      const head = controlHeadSchema.parse(verifyEnvelope(response.head, cloudKeys, { kind: "CONTROL_HEAD", issuer: "eopd-cloud", audience: identity.origin,
        serverId: identity.id, scopeId: scope.id, epoch: String(scope.epoch), bootId, requestNonce: request.payload.requestNonce,
        requestHash: hash(canonical(request)), coverageHash, intentHash: hash(canonical(response.intent)) }, wall() + 2000));
      if (head.expiresAt - head.issuedAt > 30000 || monotonic() - start > 2000 || !isAlive() || closed) throw new Error("CLOUD_READINESS_UNVERIFIED");
      clock.anchor(head.issuedAt, monotonic() - start); observer.observe("AUTHENTICATED");
      backoff.delete(expected.scopeId);
      scope = await lifecycle.ensure(expected);
      if (["LOCAL", "SEALED"].includes(scope.state) || scope.journalSequence > 0n) {
        const { sealed } = await lifecycle.seal(expected);
        await exchange("control/seal", { proof: proof("LOCAL_SEAL", scope, { sealed }) });
        return; // Sync Plan17 and durable handover Plan21 must complete before cloud resume.
      }
      if (head.state !== "CLOUD") { await lifecycle.pause(expected, "CLOUD_RECONCILIATION_REQUIRED"); return; }
      if (response.intent) {
        const intent = intentSchema.parse(verifyEnvelope(response.intent, cloudKeys, { kind: "WRITE_INTENT", issuer: "eopd-cloud", audience: identity.origin,
          serverId: identity.id, scopeId: scope.id, epoch: String(scope.epoch), checkpoint: head.checkpoint,
          controlSequence: head.controlSequence }, clock.now().latest));
        // A new reservation may already follow a committed or aborted writer.
        // Import its complete terminal receipt first, including aborts that do
        // not advance the cursor. Keep the prior control sequence so invalidate
        // can enforce the next signed intent's exact +1 sequence.
        if (BigInt(intent.controlSequence) > scope.authority.controlSequence + 1n || head.checkpoint !== String(scope.checkpoint) ||
            scope.authority.pendingIntentId && scope.authority.pendingIntentId !== response.intent.payload.intentId) {
          await refreshFeed(expected, scope);
          scope = await lifecycle.ensure(expected);
          if (BigInt(intent.controlSequence) > scope.authority.controlSequence + 1n) {
            // The signed CLOUD head binds the sole current intent. Earlier
            // reservations are terminal, including aborts never delivered here.
            // Adopt only its predecessor after the complete feed, never the
            // current sequence that invalidate must itself acknowledge.
            await lifecycle.reconcileControl(expected, { ...head, controlSequence: String(BigInt(intent.controlSequence) - 1n) });
          }
        }
        const acknowledgment = await invalidate(response.intent);
        await exchange("control/ack", { intentId: response.intent.payload.intentId, acknowledgment });
        return;
      }
      if (scope.state !== "READY" || head.checkpoint !== String(scope.checkpoint) || head.controlSequence !== String(scope.authority.controlSequence)) {
        await refreshFeed(expected, scope);
        await lifecycle.reconcileControl(expected, head);
        if (handover && await handover.controlOnly(scope)) return;
        await takeover.arm(await exchange("control/arm", { proof: await takeover.request(expected) }), expected);
      }
    } catch {
      observer.observe("REJECTED"); defer();
      if (scope && !closed) await lifecycle.pause(expected, "AUTHORITY_REVALIDATION_REQUIRED").catch(() => {});
    } finally { running.delete(expected.scopeId); }
  }
  return {
    tick,
    start() {
      if (timer || closed) throw new Error("Supervisor cannot start twice.");
      const cycle = async () => {
        const start = monotonic();
        try {
          if (!isAlive()) throw new Error("Local database unavailable.");
          const scopes = await database.localScope.findMany({ where: { serverId: identity.id }, orderBy: [{ id: "asc" }, { epoch: "desc" }], take: 1001 });
          if (scopes.length > 1000) throw new Error("Local scope bound exceeded.");
          const seen = new Set();
          await Promise.all(scopes.filter(scope => { if (seen.has(scope.id)) return false; seen.add(scope.id);
            return !backoff.has(scope.id) || backoff.get(scope.id).until <= monotonic(); })
            .map(scope => tick({ scopeId: scope.id, epoch: String(scope.epoch) })));
        } catch { clock.invalidate(); }
        if (!closed) { timer = setTimeout(cycle, Math.max(50, 2000 - (monotonic() - start))); timer.unref(); }
      };
      timer = setTimeout(cycle, 0); timer.unref();
    },
    close() { closed = true; clearTimeout(timer); clock.invalidate(); },
  };
}
