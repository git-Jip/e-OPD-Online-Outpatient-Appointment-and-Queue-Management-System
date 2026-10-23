import { randomUUID, createPublicKey } from "node:crypto";
import { canonical, hash, randomSecret, deviceKey, signEnvelope, verifyEnvelope, verifyDevice } from "../lan/security/envelopes.js";
import { clinicAccessBounds } from "../lan/security/clock.js";
import { preparationActor } from "./actor.js";
import { challengeSchema } from "../lan/security/contracts.js";

function serverKeys(server) {
  if (!server || server.revokedAt || !server.localOrigin) throw new Error("Designated LAN server unavailable.");
  return new Map([[server.publicKeyId, { publicKey: createPublicKey({ key: server.publicKey, format: "jwk" }), notBefore: 0, notAfter: 8640000000000000 }]]);
}
export function createCloudAccess({ database, signer, buildSnapshot, liveSession, now = Date.now,
  prepareTransaction = work => database.$transaction(work, { isolationLevel: "RepeatableRead", timeout: 10000 }),
  activateScope = async () => {}, clinicalAccess = false }) {
  return {
    async prepare({ actorId, clerkSessionId, challenge, devicePublicKey, deviceProof, selectedPatientIds }) {
      const server = await database.lanServer.findUnique({ where: { id: challenge?.payload?.serverId } });
      const at = now(), c = challengeSchema.parse(verifyEnvelope(challenge, serverKeys(server), {
        kind: "PREPARE_DEVICE", issuer: server.id, audience: "eopd-cloud", origin: server.localOrigin,
      }, at + 2000));
      if (c.expiresAt - c.issuedAt > 120000 || deviceKey(devicePublicKey).thumbprint !== c.deviceKeyHash) throw new Error("Invalid device preparation.");
      verifyDevice(devicePublicKey, challenge.payload, deviceProof);
      const grantId = randomUUID(), code = randomSecret(), challengeHash = hash(canonical(challenge));
      return prepareTransaction(async tx => {
        await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
        const actor = await preparationActor(tx, actorId, c.doctorId, clerkSessionId, now);
        const bound = clinicAccessBounds(now());
        const scopes = await tx.$queryRaw`SELECT * FROM "LanClinicScope" WHERE "doctorId" = ${c.doctorId}::uuid AND "clinicDate" = ${bound.clinicDate}::date FOR UPDATE`;
        const scope = scopes[0];
        if (!scope || scope.serverId !== server.id || !["UNPREPARED", "CLOUD"].includes(scope.state)) throw new Error("Scope cannot be prepared.");
        const coverageHash = await activateScope(tx, scope);
        if (clinicalAccess && !/^[a-f0-9]{64}$/.test(coverageHash ?? "")) throw new Error("Clinical access requires qualified writer coverage.");
        const issuedAt = now(), expiresAt = Math.min(clinicAccessBounds(issuedAt).expiresAt, signer.notAfter);
        const snapshot = await buildSnapshot(tx, { scope, actor, deviceId: c.deviceId, grantId, selectedPatientIds, issuedAt, expiresAt });
        verifyEnvelope(challenge, serverKeys(await tx.lanServer.findUnique({ where: { id: server.id } })), {
          kind: "PREPARE_DEVICE", issuer: server.id, audience: "eopd-cloud", origin: server.localOrigin,
        }, now() + 2000);
        if (expiresAt <= now() || clinicAccessBounds(now()).clinicDate !== bound.clinicDate) throw new Error("Preparation bounds expired.");
        const capability = signEnvelope({ kind: "STAFF_CAPABILITY", issuer: "eopd-cloud", audience: server.localOrigin,
          serverId: server.id, scopeId: scope.id, doctorId: scope.doctorId, clinicDate: bound.clinicDate,
          epoch: String(scope.epoch), checkpoint: String(scope.checkpoint), grantId, userId: actorId, deviceId: c.deviceId,
          deviceKeyHash: c.deviceKeyHash, roleCode: actor.roleCode, permission: actor.permission,
          manifestHash: snapshot.manifestHash, issuedAt, expiresAt, accessOnly: !clinicalAccess }, signer);
        await tx.lanPreparation.create({ data: { id: grantId, scopeId: scope.id, serverId: server.id, epoch: scope.epoch,
          userId: actorId, deviceId: c.deviceId, roleCode: actor.roleCode, manifestHash: snapshot.manifestHash,
          checkpoint: scope.checkpoint, preparedAt: new Date(issuedAt), expiresAt: new Date(expiresAt) } });
        await tx.lanPreparationAccess.create({ data: { preparationId: grantId, handoffHash: hash(code), challengeHash,
          capability, devicePublicKey: deviceKey(devicePublicKey).publicJwk, clerkSessionId,
          expiresAt: new Date(Math.min(issuedAt + 120000, expiresAt)) } });
        await snapshot.persist(tx, grantId);
        return { code, grantId, userId: actorId, expiresAt: Math.min(issuedAt + 120000, expiresAt), localOrigin: server.localOrigin };
      });
    },
    async redeem({ code, proof, deviceProof }) {
      const server = await database.lanServer.findUnique({ where: { id: proof?.payload?.serverId } });
      const p = verifyEnvelope(proof, serverKeys(server), { kind: "HANDOFF_REDEEM", issuer: server.id, audience: "eopd-cloud", codeHash: hash(code) }, now() + 2000);
      if (p.expiresAt - p.issuedAt > 30000) throw new Error("Invalid appliance request lifetime.");
      const access = await database.lanPreparationAccess.findUnique({ where: { handoffHash: hash(code) }, include: { preparation: { include: { scope: true } } } });
      if (!access || access.challengeHash !== p.challengeHash || access.preparation.serverId !== server.id) throw new Error("Unknown handoff.");
      const actor = await preparationActor(database, access.preparation.userId, access.preparation.scope.doctorId, access.clerkSessionId, now);
      await liveSession({ ...actor, clerkSessionId: access.clerkSessionId });
      return database.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
        await tx.$queryRaw`SELECT "preparationId" FROM "LanPreparationAccess" WHERE "handoffHash" = ${hash(code)} FOR UPDATE`;
        const current = await tx.lanPreparationAccess.findUnique({ where: { handoffHash: hash(code) }, include: { preparation: { include: { scope: true } } } });
        const prep = current.preparation;
        await preparationActor(tx, prep.userId, prep.scope.doctorId, current.clerkSessionId, now);
        verifyDevice(current.devicePublicKey, { kind: "REDEEM_DEVICE", codeHash: hash(code), challengeHash: p.challengeHash, serverId: server.id }, deviceProof);
        const enrolled = await tx.lanServer.findUnique({ where: { id: server.id } });
        const at = now();
        verifyEnvelope(proof, serverKeys(enrolled), { kind: "HANDOFF_REDEEM", issuer: server.id,
          audience: "eopd-cloud", codeHash: hash(code), challengeHash: current.challengeHash }, at + 2000);
        if (current.consumedAt || current.expiresAt <= new Date(at) || prep.revokedAt || prep.expiresAt <= new Date(at) ||
            prep.scope.epoch !== prep.epoch || enrolled.revokedAt) throw new Error("Handoff expired, consumed or revoked.");
        await tx.lanPreparationAccess.update({ where: { preparationId: prep.id }, data: { consumedAt: new Date(at) } });
        return { capability: current.capability, devicePublicKey: current.devicePublicKey, challengeHash: current.challengeHash,
          serverTime: signEnvelope({ kind: "REDEEM_TIME", issuer: "eopd-cloud", audience: server.localOrigin, serverId: server.id,
            challengeHash: p.challengeHash, requestNonce: p.requestNonce, issuedAt: at, expiresAt: at + 30000 }, signer),
          snapshot: await buildSnapshot.load(tx, prep.id) };
      });
    },
  };
}
