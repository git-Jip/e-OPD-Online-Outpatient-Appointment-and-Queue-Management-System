import { canonical, hash } from "../security/envelopes.js";
import { lockPreparation } from "../preparation/store.js";

export function createLocalAuthorityLifecycle({ database, identity, bootId, isAlive }) {
  let initialized = false;
  const healthy = () => { if (!isAlive()) throw new Error("Local database process ownership is unavailable."); };
  const key = scope => ({ scopeId_epoch: { scopeId: scope.id, epoch: scope.epoch } });
  async function owned(tx, expected, restarting = false) {
    healthy(); await lockPreparation(tx, expected.scopeId, expected.epoch);
    const scope = await tx.localScope.findUnique({ where: { id_epoch: { id: expected.scopeId, epoch: BigInt(expected.epoch) } }, include: { authority: true } });
    if (!scope || scope.serverId !== identity.id || await tx.localScope.count({ where: { id: scope.id, epoch: { gt: scope.epoch } } })) throw new Error("Current local scope is unavailable.");
    if (!scope.authority) scope.authority = await tx.localAuthority.create({ data: { scopeId: scope.id, epoch: scope.epoch, bootId } });
    if (!restarting && scope.authority.bootId !== bootId) throw new Error("Stale local process.");
    return scope;
  }
  async function stop(tx, scope, reason, forceSeal = false) {
    const previous = scope.authority.armedEvidence ?? {}, sealing = forceSeal || ["LOCAL", "SEALED"].includes(scope.state) || scope.journalSequence > 0n || scope.authority.sealedSequence !== null;
    let sealed = previous.sealed;
    if (sealing && !sealed) {
      const record = { serverId: identity.id, scopeId: scope.id, epoch: String(scope.epoch), checkpoint: String(scope.checkpoint),
        journalSequence: String(scope.journalSequence), bootId };
      sealed = { ...record, sealHash: hash(canonical(record)) };
    }
    if (sealing && (BigInt(sealed.journalSequence) !== scope.journalSequence || scope.authority.sealedSequence !== null && scope.authority.sealedSequence !== scope.journalSequence)) throw new Error("Sealed local journal changed.");
    await tx.localAuthority.update({ where: key(scope), data: { bootId, desiredState: sealing ? "RECONCILING" : "PAUSED",
      ...(sealing ? { sealedSequence: scope.journalSequence } : {}), armedEvidence: { ...previous, ...(sealed ? { sealed } : {}), pausedReason: reason } } });
    await tx.localScope.update({ where: { id_epoch: { id: scope.id, epoch: scope.epoch } }, data: { state: sealing ? "SEALED" : "BLOCKED" } });
    healthy(); return { state: sealing ? "SEALED" : "BLOCKED", reason, sealed: sealed ?? null, writeReady: false };
  }
  return {
    async initialize() {
      if (initialized) throw new Error("Local lifecycle already initialized.");
      await database.$transaction(async tx => {
        healthy(); await tx.$executeRaw`SELECT pg_advisory_xact_lock(636154341583::bigint)`;
        const scopes = await tx.localScope.findMany({ where: { serverId: identity.id }, orderBy: [{ id: "asc" }, { epoch: "desc" }], take: 1001 });
        if (scopes.length > 1000) throw new Error("Retained local scope bound exceeded.");
        const seen = new Set();
        for (const scope of scopes) {
          if (seen.has(scope.id)) continue; seen.add(scope.id);
          const current = await owned(tx, { scopeId: scope.id, epoch: scope.epoch }, true);
          await stop(tx, current, "RESTART_REQUIRES_ONLINE_VALIDATION");
        }
        healthy();
      }, { timeout: 10000 });
      initialized = true;
    },
    async ensure(expected) {
      if (!initialized) throw new Error("Local lifecycle is not initialized.");
      return database.$transaction(async tx => { const scope = await owned(tx, expected); healthy(); return scope; });
    },
    async pause(expected, reason) {
      return database.$transaction(async tx => stop(tx, await owned(tx, expected), reason));
    },
    async reconcileControl(expected, head) {
      return database.$transaction(async tx => {
        const scope = await owned(tx, expected), authority = scope.authority;
        if (!["BLOCKED", "READY", "PREPARING"].includes(scope.state) || scope.journalSequence !== 0n || authority.sealedSequence !== null ||
            head.state !== "CLOUD" || head.serverId !== identity.id || head.scopeId !== scope.id || head.epoch !== String(scope.epoch) ||
            head.checkpoint !== String(scope.checkpoint) || BigInt(head.controlSequence) < authority.controlSequence) throw new Error("Control checkpoint cannot be adopted.");
        if (authority.pendingIntentId) {
          const blocked = await tx.localBlockedIntent.findUnique({ where: { id: authority.pendingIntentId } });
          const receipt = await tx.localCloudCheckpoint.findUnique({ where: { scopeId_epoch_intentId: { scopeId: scope.id, epoch: scope.epoch, intentId: authority.pendingIntentId } } });
          if (!blocked || !receipt || receipt.previousSequence !== blocked.checkpoint || receipt.sequence !== scope.checkpoint ||
              receipt.signedEvidence.payload.payloadHash !== blocked.payloadHash || blocked.controlSequence !== authority.controlSequence) throw new Error("Cloud transaction is not terminal.");
        }
        await tx.localAuthority.update({ where: key(scope), data: { pendingIntentId: null, controlSequence: BigInt(head.controlSequence) } });
        healthy();
      });
    },
    async seal(expected, reason = "CLOUD_RECONNECTED") {
      return database.$transaction(async tx => stop(tx, await owned(tx, expected), reason, true));
    },
    async status(expected) {
      return database.$transaction(async tx => {
        const scope = await owned(tx, expected); healthy();
        return { scopeId: scope.id, epoch: String(scope.epoch), checkpoint: String(scope.checkpoint), state: scope.state,
          desiredState: scope.authority.desiredState, sealedSequence: scope.authority.sealedSequence === null ? null : String(scope.authority.sealedSequence),
          reason: scope.authority.armedEvidence?.pausedReason ?? null, writeReady: false };
      });
    },
  };
}
