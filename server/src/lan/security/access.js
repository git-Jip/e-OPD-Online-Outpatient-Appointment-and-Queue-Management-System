import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { canonical, hash, randomSecret, deviceKey, signEnvelope, verifyEnvelope, verifyDevice } from "./envelopes.js";
import { capabilitySchema } from "./contracts.js";

export function createLocalAccess({ database, identity, cloudKeys, clock, exchange, importSnapshot, wall = Date.now, monotonic = () => performance.now() }) {
  async function session(tx, token) {
    const row = await tx.localAccessSession.findUnique({ where: { tokenHash: hash(token ?? "") }, include: { grant: { include: { scope: true } } } });
    if (!row) throw new Error("Prepared device session required.");
    const time = clock.now(), grant = row.grant, scope = grant.scope;
    const cap = capabilitySchema.parse(verifyEnvelope(JSON.parse(Buffer.from(grant.capability)), cloudKeys, {
      kind: "STAFF_CAPABILITY", issuer: "eopd-cloud", audience: identity.origin, serverId: identity.id,
      grantId: grant.id, scopeId: scope.id, epoch: String(scope.epoch), userId: grant.userId, deviceId: grant.deviceId,
      doctorId: scope.doctorId, clinicDate: scope.clinicDate.toISOString().slice(0, 10), roleCode: grant.roleCode,
      deviceKeyHash: deviceKey(row.devicePublicKey).thumbprint,
    }, time.latest));
    if (row.revokedAt || grant.revokedAt || time.latest >= +row.expiresAt || time.latest >= +grant.expiresAt ||
        time.latest >= +scope.expiresAt || time.earliest < +scope.preparedAt ||
        await tx.localScope.count({ where: { id: scope.id, epoch: { gt: scope.epoch } } })) throw new Error("Local access expired or revoked.");
    return { row, grant, scope, cap, time };
  }
  return {
    async challenge({ deviceId, doctorId, publicKey }) {
      const key = deviceKey(publicKey), at = wall(), id = randomUUID();
      const challenge = signEnvelope({ id, kind: "PREPARE_DEVICE", issuer: identity.id, audience: "eopd-cloud", serverId: identity.id,
        origin: identity.origin, deviceId, doctorId, deviceKeyHash: key.thumbprint, nonce: randomSecret(), issuedAt: at, expiresAt: at + 120000 }, identity.signer);
      await database.localPreparationChallenge.create({ data: { id, challenge, devicePublicKey: key.publicJwk, expiresAt: new Date(at + 120000) } });
      return challenge;
    },
    async redeem({ challengeId, code, deviceProof, previousToken }) {
      const challenge = await database.localPreparationChallenge.findUnique({ where: { id: challengeId } });
      if (!challenge || challenge.consumedAt || +challenge.expiresAt <= wall()) throw new Error("Online device preparation required.");
      const challengeHash = hash(canonical(challenge.challenge));
      verifyDevice(challenge.devicePublicKey, { kind: "REDEEM_DEVICE", codeHash: hash(code), challengeHash, serverId: identity.id }, deviceProof);
      const requestNonce = randomSecret(), start = monotonic(), at = wall();
      const proof = signEnvelope({ kind: "HANDOFF_REDEEM", issuer: identity.id, audience: "eopd-cloud", serverId: identity.id,
        codeHash: hash(code), challengeHash, requestNonce, issuedAt: at, expiresAt: at + 30000 }, identity.signer);
      const response = await exchange({ code, proof, deviceProof });
      const observed = verifyEnvelope(response.serverTime, cloudKeys, { kind: "REDEEM_TIME", issuer: "eopd-cloud", audience: identity.origin,
        serverId: identity.id, challengeHash, requestNonce }, wall() + 2000);
      if (observed.expiresAt - observed.issuedAt > 30000) throw new Error("Invalid clock anchor.");
      clock.anchor(observed.issuedAt, monotonic() - start);
      const cap = capabilitySchema.parse(verifyEnvelope(response.capability, cloudKeys, { kind: "STAFF_CAPABILITY", issuer: "eopd-cloud",
        audience: identity.origin, serverId: identity.id, doctorId: challenge.challenge.payload.doctorId,
        deviceId: challenge.challenge.payload.deviceId, deviceKeyHash: deviceKey(challenge.devicePublicKey).thumbprint }, clock.now().latest));
      if (response.challengeHash !== challengeHash || deviceKey(response.devicePublicKey).thumbprint !== cap.deviceKeyHash) throw new Error("Handoff identity mismatch.");
      const token = randomSecret(), csrf = randomSecret(), id = randomUUID();
      return database.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "LocalPreparationChallenge" WHERE id = ${challengeId}::uuid FOR UPDATE`;
        const locked = await tx.localPreparationChallenge.findUnique({ where: { id: challengeId } });
        if (locked.consumedAt || +locked.expiresAt <= clock.now().latest) throw new Error("Preparation already consumed or expired.");
        const scope = await importSnapshot(tx, response.snapshot, cap);
        const expiry = new Date(Math.min(cap.expiresAt, +scope.expiresAt));
        if (+expiry <= clock.now().latest) throw new Error("Prepared access has expired.");
        // Account changes revoke previous sessions; evidence/grants remain intact.
        await tx.localAccessSession.updateMany({ where: { revokedAt: null, OR: [
          { tokenHash: hash(previousToken ?? "") }, { grant: { deviceId: cap.deviceId } },
        ] }, data: { revokedAt: new Date(clock.now().latest) } });
        await tx.localGrant.create({ data: { id: cap.grantId, scopeId: cap.scopeId, epoch: BigInt(cap.epoch), userId: cap.userId,
          deviceId: cap.deviceId, roleCode: cap.roleCode, capability: Buffer.from(canonical(response.capability)), expiresAt: expiry } });
        await tx.localAccessSession.create({ data: { id, tokenHash: hash(token), csrfHash: hash(csrf), grantId: cap.grantId,
          scopeId: cap.scopeId, epoch: BigInt(cap.epoch), devicePublicKey: challenge.devicePublicKey, createdAt: new Date(clock.now().latest), expiresAt: expiry } });
        await tx.localPreparationChallenge.update({ where: { id: challengeId }, data: { consumedAt: new Date(clock.now().latest) } });
        return { token, csrf, sessionId: id, userId: cap.userId, expiresAt: +expiry };
      });
    },
    async nonce({ token, csrf, method, path, bodyHash }) {
      return database.$transaction(async tx => {
        const current = await session(tx, token);
        if (hash(csrf ?? "") !== current.row.csrfHash) throw new Error("CSRF proof required.");
        const nonce = randomSecret(), id = randomUUID();
        await tx.localRequestNonce.create({ data: { id, sessionId: current.row.id, nonceHash: hash(nonce), method, path, bodyHash,
          expiresAt: new Date(Math.min(current.time.latest + 30000, +current.row.expiresAt)) } });
        return { nonceId: id, nonce, sessionId: current.row.id, method, path, bodyHash };
      });
    },
    async authorize({ token, csrf, nonceId, nonce, signature, method, path, body }, work = async current => ({
      roleCode: current.grant.roleCode, doctorId: current.scope.doctorId, scopeId: current.scope.id,
      epoch: String(current.scope.epoch), userId: current.grant.userId,
      expiresAt: +current.row.expiresAt, writeReady: false,
    }), { before } = {}) {
      return database.$transaction(async tx => {
        if (before) await before(tx);
        const ids = await tx.$queryRaw`SELECT id FROM "LocalAccessSession" WHERE "tokenHash" = ${hash(token ?? "")} FOR UPDATE`;
        if (!ids.length) throw new Error("Prepared session required.");
        const current = await session(tx, token), bodyHash = hash(canonical(body ?? null));
        if (hash(csrf ?? "") !== current.row.csrfHash) throw new Error("CSRF proof required.");
        verifyDevice(current.row.devicePublicKey, { kind: "LOCAL_REQUEST", protocolVersion: 1,
          sessionId: current.row.id, nonceId, nonce, method, path, bodyHash }, signature);
        const consumed = await tx.localRequestNonce.updateMany({ where: { id: nonceId, sessionId: current.row.id,
          nonceHash: hash(nonce), method, path, bodyHash, usedAt: null, expiresAt: { gt: new Date(clock.now().latest) } }, data: { usedAt: new Date(clock.now().latest) } });
        if (consumed.count !== 1) throw new Error("Request proof expired, changed or replayed.");
        const result = await work(current, tx);
        if (clock.now().latest >= +current.row.expiresAt || clock.now().latest >= +current.scope.expiresAt) throw new Error("Prepared access expired during request.");
        return result;
      });
    },
    async logout(input) {
      return this.authorize(input, async (current, tx) => {
        await tx.localAccessSession.update({ where: { id: current.row.id }, data: { revokedAt: new Date(clock.now().latest) } });
        return { locked: true };
      });
    },
    async socket(socket, input, validate = () => {}) {
      if (input.method !== "GET" || input.path !== "/api/lan/v1/socket" || input.body != null) throw new Error("Scoped socket proof required.");
      await this.authorize(input, current => { validate(current); return null; });
      const check = async () => { const current = await session(database, input.token);
        if (hash(input.csrf ?? "") !== current.row.csrfHash) throw new Error("CSRF proof required."); validate(current); return current; };
      await check();
      let checking = false;
      const timer = setInterval(() => {
        if (checking) return;
        checking = true;
        void check().catch(() => { clearInterval(timer); socket.disconnect(true); }).finally(() => { checking = false; });
      }, 250);
      timer.unref(); socket.once("disconnect", () => clearInterval(timer));
      return check;
    },
  };
}
