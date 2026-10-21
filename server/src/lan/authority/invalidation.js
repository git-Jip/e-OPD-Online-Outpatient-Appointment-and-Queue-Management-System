import { verifyEnvelope } from "../security/envelopes.js";
import { bindIntent, intentSchema, signedControl } from "../../clinic-outage/authorityProtocol.js";
import { lockPreparation } from "../preparation/store.js";
import { controlOnlyScope } from "./handover.js";

export function createLocalInvalidation({ database, identity, cloudKeys, clock, bootId }) {
  return async request => {
    const p = intentSchema.parse(verifyEnvelope(request, cloudKeys, { kind: "WRITE_INTENT", issuer: "eopd-cloud", audience: identity.origin, serverId: identity.id }, clock.now().latest));
    if (p.expiresAt - p.issuedAt > 30000) throw new Error("Invalid control lifetime.");
    return database.$transaction(async tx => {
      await lockPreparation(tx, p.scopeId, p.epoch);
      const scope = await tx.localScope.findUnique({ where: { id_epoch: { id: p.scopeId, epoch: BigInt(p.epoch) } } });
      const controlOnly = scope && await controlOnlyScope(tx, scope);
      const at = clock.now().latest;
      verifyEnvelope(request, cloudKeys, { kind: "WRITE_INTENT", issuer: "eopd-cloud", audience: identity.origin, serverId: identity.id }, at);
      if (!scope || scope.serverId !== identity.id || scope.doctorId !== p.doctorId || scope.clinicDate.toISOString().slice(0, 10) !== p.clinicDate ||
          scope.checkpoint !== BigInt(p.checkpoint) || !["PREPARING", "READY", "BLOCKED"].includes(scope.state) || !controlOnly && +scope.expiresAt <= at ||
          await tx.localScope.count({ where: { id: scope.id, epoch: { gt: scope.epoch } } }) ||
          await tx.localCloudCheckpoint.count({ where: { scopeId: scope.id, epoch: scope.epoch, intentId: p.intentId } }) ||
          await tx.localOperation.count({ where: { scopeId: scope.id, epoch: scope.epoch } })) throw new Error("Local ownership/checkpoint refuses this cloud writer.");
      let authority = await tx.localAuthority.findUnique({ where: { scopeId_epoch: { scopeId: scope.id, epoch: scope.epoch } } });
      authority ??= await tx.localAuthority.create({ data: { scopeId: scope.id, epoch: scope.epoch, bootId } });
      const prior = await tx.localBlockedIntent.findUnique({ where: { id: p.intentId } });
      if (authority.pendingIntentId && authority.pendingIntentId !== p.intentId) {
        const blocked = await tx.localBlockedIntent.findUnique({ where: { id: authority.pendingIntentId } });
        const receipt = await tx.localCloudCheckpoint.findUnique({ where: { scopeId_epoch_intentId: {
          scopeId: scope.id, epoch: scope.epoch, intentId: authority.pendingIntentId } } });
        if (!blocked || !receipt || receipt.previousSequence !== blocked.checkpoint || receipt.sequence !== scope.checkpoint ||
            receipt.signedEvidence.payload.payloadHash !== blocked.payloadHash || blocked.controlSequence !== authority.controlSequence) throw new Error("Previous cloud writer is not completely terminal.");
      }
      if (authority.bootId !== bootId ||
          prior && JSON.stringify(bindIntent(prior.request.payload)) !== JSON.stringify(bindIntent(p)) ||
          !prior && BigInt(p.controlSequence) !== authority.controlSequence + 1n || prior && authority.pendingIntentId !== p.intentId) throw new Error("Stale process/control intent.");
      const ack = signedControl({ kind: "BLOCKED_ACK", issuer: identity.id, audience: "eopd-cloud", ...bindIntent(p) }, identity.signer, at);
      if (!prior) await tx.localBlockedIntent.create({ data: { id: p.intentId, scopeId: scope.id, epoch: scope.epoch,
        controlSequence: BigInt(p.controlSequence), checkpoint: scope.checkpoint, payloadHash: p.payloadHash,
        request, acknowledgment: ack, receivedAt: new Date(at) } });
      await tx.localScope.update({ where: { id_epoch: { id: scope.id, epoch: scope.epoch } }, data: { state: "BLOCKED" } });
      await tx.localAuthority.update({ where: { scopeId_epoch: { scopeId: scope.id, epoch: scope.epoch } },
        data: { pendingIntentId: p.intentId, controlSequence: BigInt(p.controlSequence), desiredState: "CLOUD" } });
      return ack;
    });
  };
}
