import { z } from "zod";
import { canonical, hash, verifyEnvelope } from "../security/envelopes.js";
import { capabilitySchema } from "../security/contracts.js";
import { MAX_BYTES, manifestSchema } from "./contracts.js";
import { checkpointSchema, feedHeadSchema, checkpointContentHash } from "./feedContracts.js";
import { lockPreparation } from "./store.js";
import { verifySnapshot } from "./bindings.js";
import { controlOnlyScope } from "../authority/handover.js";

const envelope = z.object({ payload: z.record(z.string(), z.unknown()), signature: z.string().max(200) }).strict();
const responseSchema = z.object({ head: envelope, checkpoints: z.array(envelope).max(100),
  snapshots: z.array(z.object({ manifest: envelope, projection: z.record(z.string(), z.unknown()) }).strict()).max(10000) }).strict();

export function createLocalCheckpointFeed({ database, identity, cloudKeys, clock, store }) {
  async function lockedScope(tx, expected) {
    await lockPreparation(tx, expected.scopeId, expected.epoch);
    const scope = await tx.localScope.findUnique({ where: { id_epoch: { id: expected.scopeId, epoch: BigInt(expected.epoch) } } });
    if (!scope || scope.serverId !== identity.id || !["PREPARING", "READY", "BLOCKED"].includes(scope.state) || +scope.expiresAt <= clock.now().latest && !await controlOnlyScope(tx, scope) ||
        await tx.localScope.count({ where: { id: scope.id, epoch: { gt: scope.epoch } } }) ||
        await tx.localOperation.count({ where: { scopeId: scope.id, epoch: scope.epoch } })) throw new Error("Scope cannot refresh while owned, expired or holding local evidence.");
    return scope;
  }
  return {
    async pause(expected) {
      // This commit precedes any cloud request or untrusted response processing.
      return database.$transaction(async tx => {
        const scope = await lockedScope(tx, expected);
        return tx.localScope.update({ where: { id_epoch: { id: scope.id, epoch: scope.epoch } }, data: { state: "BLOCKED" } });
      });
    },
    async apply(response, expected) {
      await this.pause(expected);
      if (Buffer.byteLength(canonical(response)) > MAX_BYTES) throw new Error("Complete feed exceeds byte bound.");
      responseSchema.parse(response);
      const base = { issuer: "eopd-cloud", audience: identity.origin, serverId: identity.id, scopeId: expected.scopeId, epoch: String(expected.epoch) };
      const head = feedHeadSchema.parse(verifyEnvelope(response.head, cloudKeys, { ...base, kind: "CLOUD_FEED_HEAD",
        from: String(expected.from), requestNonce: expected.requestNonce }, clock.now().latest));
      if (head.expiresAt - head.issuedAt > 30000 || head.dataHash !== hash(canonical({ checkpoints: response.checkpoints, snapshots: response.snapshots }))) throw new Error("Incomplete or substituted feed.");
      return database.$transaction(async tx => {
        const scope = await lockedScope(tx, expected), localCheckpoint = scope.checkpoint;
        if (BigInt(head.from) > localCheckpoint || BigInt(head.to) < localCheckpoint) throw new Error("Feed cursor regressed or has a gap.");
        const grants = await tx.localGrant.findMany({ where: { scopeId: scope.id, epoch: scope.epoch, revokedAt: null,
          expiresAt: { gt: new Date(clock.now().latest) } } });
        const caps = new Map(grants.map(grant => [grant.id, capabilitySchema.parse(verifyEnvelope(JSON.parse(Buffer.from(grant.capability)), cloudKeys,
          { kind: "STAFF_CAPABILITY", ...base, grantId: grant.id, userId: grant.userId, deviceId: grant.deviceId, roleCode: grant.roleCode,
            doctorId: scope.doctorId, clinicDate: scope.clinicDate.toISOString().slice(0, 10) }, clock.now().latest))]));
        const snapshots = new Map(), usedSnapshots = new Set(), intents = new Set();
        for (const snapshot of response.snapshots) {
          const p = manifestSchema.parse(verifyEnvelope(snapshot.manifest, cloudKeys, { ...base, kind: "PREPARED_SNAPSHOT", doctorId: scope.doctorId,
            clinicDate: scope.clinicDate.toISOString().slice(0, 10) }, clock.now().latest));
          const key = `${p.grantId}:${p.checkpoint}`;
          if (snapshots.has(key)) throw new Error("Duplicate snapshot version.");
          verifySnapshot(snapshot, caps.get(p.grantId) ?? p, cloudKeys, clock.now().latest, p.checkpoint, false);
          snapshots.set(key, snapshot);
        }
        let cursor = BigInt(head.from);
        for (const envelope of response.checkpoints) {
          const p = checkpointSchema.parse(verifyEnvelope(envelope, cloudKeys, { ...base, kind: "CLOUD_CHECKPOINT" }, clock.now().latest));
          const sequence = BigInt(p.sequence), previous = BigInt(p.previousSequence), contentHash = checkpointContentHash(p);
          if (p.expiresAt - p.issuedAt > 30000 || intents.has(p.intentId) || previous !== cursor ||
              sequence !== previous + (p.committed ? 1n : 0n) || !p.committed && p.changes.length) throw new Error("Checkpoint order, intent or arithmetic mismatch.");
          intents.add(p.intentId); cursor = sequence;
          const prior = await tx.localCloudCheckpoint.findUnique({ where: { scopeId_epoch_intentId: { scopeId: scope.id, epoch: scope.epoch, intentId: p.intentId } } });
          if (prior && (prior.id !== p.id || prior.contentHash !== contentHash)) throw new Error("Terminal checkpoint content changed.");
          if (!prior && sequence <= localCheckpoint && p.committed) throw new Error("Committed checkpoint is missing its retained receipt.");
          const changes = new Map();
          for (const change of p.changes) {
            if (changes.has(change.grantId)) throw new Error("Conflicting grant changes.");
            changes.set(change.grantId, change);
            if (change.kind === "SNAPSHOT") {
              const key = `${change.grantId}:${p.sequence}`, snapshot = snapshots.get(key);
              if (!snapshot || hash(canonical(snapshot.manifest)) !== change.manifestHash) throw new Error("Missing referenced snapshot.");
              usedSnapshots.add(key);
              if (!prior && caps.has(change.grantId)) await store.persist(tx, snapshot, caps.get(change.grantId), p.sequence, false);
            } else if (!prior && caps.has(change.grantId)) {
              await tx.localGrant.update({ where: { id: change.grantId }, data: { revokedAt: new Date(clock.now().latest) } }); caps.delete(change.grantId);
            }
          }
          if (!prior && p.committed && [...caps.keys()].some(id => !changes.has(id))) throw new Error("Incomplete prepared grant coverage.");
          if (!prior) await tx.localCloudCheckpoint.create({ data: { id: p.id, scopeId: scope.id, epoch: scope.epoch, intentId: p.intentId,
            previousSequence: previous, sequence, committed: p.committed, contentHash, signedEvidence: envelope } });
        }
        if (cursor !== BigInt(head.to) || usedSnapshots.size !== snapshots.size) throw new Error("Incomplete head or unreferenced snapshot.");
        // Revalidate time after locks/encryption; all rows and the cursor commit together.
        const at = clock.now().latest;
        verifyEnvelope(response.head, cloudKeys, { ...base, kind: "CLOUD_FEED_HEAD", requestNonce: expected.requestNonce }, at);
        if (+scope.expiresAt <= at && !await controlOnlyScope(tx, scope) || [...caps.values()].some(cap => cap.expiresAt <= at) ||
            response.snapshots.some(snapshot => snapshot.manifest.payload.expiresAt <= at)) throw new Error("Preparation expired before checkpoint commit.");
        await tx.localScope.update({ where: { id_epoch: { id: scope.id, epoch: scope.epoch } }, data: { checkpoint: cursor, state: "BLOCKED" } });
        return { checkpoint: String(cursor), writeReady: false, reason: "CLOUD_FENCE_NOT_IMPLEMENTED" };
      }, { timeout: 10000 });
    },
  };
}
