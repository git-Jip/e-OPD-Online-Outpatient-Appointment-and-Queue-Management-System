import { canonical, hash, randomSecret, verifyEnvelope } from "../security/envelopes.js";
import { signedControl, armedSchema } from "../../clinic-outage/authorityProtocol.js";
import { capabilitySchema } from "../security/contracts.js";
import { verifySnapshot } from "../preparation/bindings.js";
import { lockPreparation } from "../preparation/store.js";

export function createLocalTakeover({ database, identity, cloudKeys, clock, bootId, store, coverageHash }) {
  async function current(tx, expected) {
    await lockPreparation(tx, expected.scopeId, expected.epoch);
    const scope = await tx.localScope.findUnique({ where: { id_epoch: { id: expected.scopeId, epoch: BigInt(expected.epoch) } }, include: { authority: true } });
    const time = clock.now();
    if (!scope || scope.serverId !== identity.id || !["READY", "BLOCKED", "LOCAL"].includes(scope.state) ||
        time.earliest < +scope.preparedAt || time.latest >= +scope.expiresAt ||
        await tx.localScope.count({ where: { id: scope.id, epoch: { gt: scope.epoch } } })) throw new Error("Prepared local authority is unavailable.");
    if (scope.authority?.bootId !== bootId || scope.authority.sealedSequence !== null) throw new Error("Restarted or sealed authority must reconcile online.");
    return scope;
  }
  async function manifests(tx, scope) {
    const at = clock.now().latest, grants = await tx.localGrant.findMany({ where: { scopeId: scope.id, epoch: scope.epoch,
      revokedAt: null, expiresAt: { gt: new Date(at) } }, orderBy: { id: "asc" }, take: 101 });
    if (!grants.length || grants.length > 100) throw new Error("Complete prepared grants required.");
    const result = [];
    for (const grant of grants) {
      const cap = capabilitySchema.parse(verifyEnvelope(JSON.parse(Buffer.from(grant.capability)), cloudKeys, { kind: "STAFF_CAPABILITY", issuer: "eopd-cloud",
        audience: identity.origin, serverId: identity.id, scopeId: scope.id, epoch: String(scope.epoch), doctorId: scope.doctorId,
        clinicDate: scope.clinicDate.toISOString().slice(0, 10), grantId: grant.id, userId: grant.userId, deviceId: grant.deviceId, roleCode: grant.roleCode }, at));
      const snapshot = await store.load(tx, grant.id, scope.checkpoint);
      const verified = verifySnapshot(snapshot, cap, cloudKeys, at, scope.checkpoint, scope.checkpoint === BigInt(cap.checkpoint));
      if (!verified.projection.patients.length || verified.projection.blockers.length) throw new Error("Prepared records are incomplete or blocked.");
      result.push({ grantId: grant.id, hash: hash(canonical(snapshot.manifest)) });
    }
    if (clock.now().latest >= +scope.expiresAt) throw new Error("Preparation expired while validating records.");
    return result;
  }
  async function terminal(tx, scope) {
    if (!scope.authority.pendingIntentId) return;
    const blocked = await tx.localBlockedIntent.findUnique({ where: { id: scope.authority.pendingIntentId } });
    const receipt = await tx.localCloudCheckpoint.findUnique({ where: { scopeId_epoch_intentId: { scopeId: scope.id, epoch: scope.epoch, intentId: scope.authority.pendingIntentId } } });
    if (!blocked || !receipt || receipt.previousSequence !== blocked.checkpoint || receipt.sequence !== scope.checkpoint ||
        receipt.signedEvidence.payload.payloadHash !== blocked.payloadHash || blocked.controlSequence !== scope.authority.controlSequence) throw new Error("Pending cloud writer has no complete terminal checkpoint.");
  }
  function evidence(scope) {
    const record = scope.authority.armedEvidence;
    const p = armedSchema.parse(verifyEnvelope(record?.response, cloudKeys, { kind: "STANDBY_ARMED", issuer: "eopd-cloud", audience: identity.origin,
      serverId: identity.id, scopeId: scope.id, epoch: String(scope.epoch), checkpoint: String(scope.checkpoint), bootId,
      controlSequence: String(scope.authority.controlSequence), coverageHash, requestHash: hash(canonical(record?.request ?? null)),
    }, record?.validatedAt));
    if (!Number.isSafeInteger(record?.validatedAt) || record.validatedAt > clock.now().latest || scope.authority.coverageHash !== coverageHash) throw new Error("Invalid retained arming provenance.");
    return p;
  }
  return {
    async request(expected) {
      return database.$transaction(async tx => {
        const scope = await current(tx, expected);
        if (scope.state === "LOCAL" || scope.journalSequence !== 0n || await tx.localOperation.count({ where: { scopeId: scope.id, epoch: scope.epoch } })) throw new Error("Local work must reconcile before rearming.");
        await terminal(tx, scope);
        const request = signedControl({ kind: "ARM_REQUEST", issuer: identity.id, audience: "eopd-cloud", serverId: identity.id,
          scopeId: scope.id, epoch: String(scope.epoch), checkpoint: String(scope.checkpoint), controlSequence: String(scope.authority.controlSequence),
          bootId, requestNonce: randomSecret(), manifests: await manifests(tx, scope) }, identity.signer, clock.now().latest);
        await tx.localScope.update({ where: { id_epoch: { id: scope.id, epoch: scope.epoch } }, data: { state: "BLOCKED" } });
        await tx.localAuthority.update({ where: { scopeId_epoch: { scopeId: scope.id, epoch: scope.epoch } }, data: { armedEvidence: { request }, desiredState: "PREPARING_TAKEOVER" } });
        return request;
      });
    },
    async arm(response, expected) {
      return database.$transaction(async tx => {
        const scope = await current(tx, expected), request = scope.authority.armedEvidence?.request;
        if (!["BLOCKED", "READY"].includes(scope.state) || !coverageHash || !request) throw new Error("Arming request is not current.");
        const validatedAt = Math.ceil(clock.now().latest);
        const p = armedSchema.parse(verifyEnvelope(response, cloudKeys, { kind: "STANDBY_ARMED", issuer: "eopd-cloud", audience: identity.origin,
          serverId: identity.id, scopeId: scope.id, epoch: String(scope.epoch), checkpoint: String(scope.checkpoint), bootId,
          controlSequence: String(scope.authority.controlSequence), coverageHash, requestHash: hash(canonical(request)), requestNonce: request.payload.requestNonce,
        }, validatedAt));
        if (p.expiresAt - p.issuedAt > 30000 || canonical(p.manifests) !== canonical(request.payload.manifests) ||
            canonical(p.manifests) !== canonical(await manifests(tx, scope))) throw new Error("Arming projection is incomplete.");
        await terminal(tx, scope);
        verifyEnvelope(response, cloudKeys, { requestHash: hash(canonical(request)) }, clock.now().latest);
        // Both takeover and invalidation use this same durable scope lock.
        await tx.localAuthority.update({ where: { scopeId_epoch: { scopeId: scope.id, epoch: scope.epoch } },
          data: { pendingIntentId: null, coverageHash, armedEvidence: { request, response, validatedAt }, desiredState: "READY" } });
        await tx.localScope.update({ where: { id_epoch: { id: scope.id, epoch: scope.epoch } }, data: { state: "READY" } });
        return { state: "READY", writeReady: false };
      });
    },
    async takeover(expected) {
      return database.$transaction(async tx => {
        const scope = await current(tx, expected), p = evidence(scope);
        if (!["READY", "LOCAL"].includes(scope.state) || scope.authority.pendingIntentId || scope.authority.desiredState !== (scope.state === "LOCAL" ? "LOCAL" : "READY") ||
            canonical(p.manifests) !== canonical(await manifests(tx, scope)) || scope.state === "READY" && scope.journalSequence !== 0n) throw new Error("Exclusive local takeover cannot be proven.");
        await tx.localAuthority.update({ where: { scopeId_epoch: { scopeId: scope.id, epoch: scope.epoch } }, data: { desiredState: "LOCAL" } });
        await tx.localScope.update({ where: { id_epoch: { id: scope.id, epoch: scope.epoch } }, data: { state: "LOCAL" } });
        return { state: "LOCAL", epoch: String(scope.epoch), checkpoint: String(scope.checkpoint) };
      });
    },
    async authorizeWrite(tx, expected) {
      const scope = await current(tx, expected); evidence(scope);
      if (scope.state !== "LOCAL" || scope.authority.desiredState !== "LOCAL" || scope.authority.pendingIntentId) throw new Error("Local writer is not the owner.");
      return scope;
    },
  };
}
