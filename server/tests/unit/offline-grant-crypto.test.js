import assert from "node:assert/strict";
import { createPublicKey, randomBytes, randomUUID, webcrypto } from "node:crypto";
import test from "node:test";
import { canonicalJson, OFFLINE_AUDIENCE, OFFLINE_ISSUER } from "../../../shared/offlineProtocol.js";
import { verifyOfflineGrant } from "../../../client/src/offline/grant.js";
import { offlineDigest, signOfflineGrant, verifyInstallationProof } from "../../src/security/offlineGrantCrypto.js";
import { escrowBinding, openOfflineDataKey, sealOfflineDataKey } from "../../src/security/offlineRecoveryCrypto.js";
import { readOfflineKeys } from "../../src/config/offlineKeys.js";
import { keyPair, proof, testKeyConfig, testKeys } from "./support/offline-crypto-fixtures.js";

function fixture() {
  const keys = testKeys();
  const payload = { v: 1, iss: OFFLINE_ISSUER, aud: OFFLINE_AUDIENCE, grantId: randomUUID(), preparationId: randomUUID(),
    deviceId: randomUUID(), installationId: randomUUID(), ownerUserId: randomUUID(), vaultId: randomUUID(),
    keyThumbprint: offlineDigest(keys.signing.keys.signing_v1.jwk), role: "DOCTOR_SECRETARY", actions: ["queue.history", "bill.draft", "cash.capture"],
    doctorId: randomUUID(), queueSessionId: randomUUID(), claimId: randomUUID(), clinicDate: "2026-10-19",
    issuedAt: "2026-10-19T00:00:00.000Z", expiresAt: "2026-10-19T09:00:00.000Z", scope: { patientIds: [randomUUID()] },
    manifestHash: offlineDigest({ test: "snapshot" }), signingKeyId: "signing_v1" };
  const token = signOfflineGrant(payload, keys.signing);
  return { keys, payload, token, trusted: { signing_v1: keys.signing.keys.signing_v1.jwk },
    verify: (t = token, p = payload, opts = {}) => verifyOfflineGrant(t, { signing_v1: keys.signing.keys.signing_v1.jwk }, p,
      { now: new Date("2026-10-19T01:00:00Z"), ...opts }) };
}

test("Node P1363 grants verify with real WebCrypto and deterministic canonical bytes", async () => {
  const f = fixture();
  assert.deepEqual(await f.verify(), f.payload);
  assert.equal(Buffer.from(f.token.signature, "base64url").length, 64);
  assert.equal(canonicalJson({ z: 1, a: { z: 2, a: [true, null] } }), '{"a":{"a":[true,null],"z":2},"z":1}');
  const pair = await webcrypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await webcrypto.subtle.exportKey("jwk", pair.publicKey);
  const publicKey = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
  const message = { purpose: "eopd:offline:enroll", nonce: randomUUID() };
  const signature = await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, Buffer.from(canonicalJson(message)));
  verifyInstallationProof(publicKey, message, Buffer.from(signature).toString("base64url"));
  assert.throws(() => verifyInstallationProof(publicKey, { ...message, nonce: "altered" }, Buffer.from(signature).toString("base64url")));
});

test("altered bytes, signature, key IDs, algorithms and versions fail closed", async () => {
  const f = fixture();
  for (const patch of [{ payload: Buffer.from(canonicalJson({ ...f.payload, actions: ["diagnosis.draft"] })).toString("base64url") },
    { signature: proof(keyPair(), f.payload) }, { kid: "unknown" }, { alg: "none" }, { v: 2 }, { payload: `${f.token.payload}=` }]) {
    await assert.rejects(f.verify({ ...f.token, ...patch }));
  }
  await assert.rejects(verifyOfflineGrant(f.token, { signing_v1: keyPair().publicKey.export({ format: "jwk" }) }, f.payload));
});

test("sealed account/device/manifest/role/doctor scope and exact time boundaries are required", async () => {
  const f = fixture();
  for (const field of ["ownerUserId", "deviceId", "installationId", "vaultId", "role", "doctorId", "queueSessionId", "manifestHash", "keyThumbprint"]) {
    await assert.rejects(f.verify(f.token, { ...f.payload, [field]: "foreign" }), /match this vault/);
  }
  await assert.rejects(f.verify(f.token, {}));
  await assert.rejects(f.verify(f.token, f.payload, { now: new Date(f.payload.expiresAt) }));
  await assert.rejects(f.verify(f.token, f.payload, { now: new Date("2026-10-18T23:59:59Z") }));
  assert.deepEqual(await f.verify(f.token, f.payload, { now: new Date("2026-11-01T00:00:00Z"), allowExpired: true }), f.payload);
  assert.throws(() => signOfflineGrant({ ...f.payload, expiresAt: "2026-10-19T13:00:00.000Z" }, f.keys.signing));
  assert.throws(() => signOfflineGrant({ ...f.payload, clinicDate: "2026-10-20" }, f.keys.signing));
});

test("signing/recovery configuration uses separate validated keys and retains old readers", async () => {
  assert.deepEqual(readOfflineKeys({}), { signing: null, recovery: null });
  for (const config of [{ EOPD_OFFLINE_CLINIC_RELEASE: "enabled" }, { OFFLINE_GRANT_KEYS: "not-json" }, testKeyConfig(...(() => { const p = keyPair(); return [p, p]; })())]) {
    assert.throws(() => readOfflineKeys(config), /configuration is invalid/);
  }
  const f = fixture();
  const next = keyPair();
  const config = testKeyConfig(next);
  const ring = JSON.parse(config.OFFLINE_GRANT_KEYS);
  ring.activeKid = "signing_v2";
  ring.keys[0].kid = "signing_v2";
  ring.keys.push({ kid: "signing_v1", publicKeyPem: createPublicKey(f.keys.signing.keys.signing_v1.privateKey).export({ type: "spki", format: "pem" }) });
  const rotated = readOfflineKeys({ ...config, OFFLINE_GRANT_KEYS: JSON.stringify(ring) });
  assert.deepEqual(await verifyOfflineGrant(f.token, Object.fromEntries(Object.entries(rotated.signing.keys).map(([id, k]) => [id, k.jwk])), f.payload,
    { now: new Date("2026-10-19T01:00:00Z") }), f.payload);
});

test("escrow authenticates owner/vault/purpose, tampering and retained recovery keys", () => {
  const keys = testKeys();
  const dataKey = randomBytes(32);
  const binding = escrowBinding({ ownerUserId: randomUUID(), deviceId: randomUUID(), vaultId: randomUUID(), envelopeVersion: 1 });
  const envelope = sealOfflineDataKey(dataKey, keys.recovery.keys.recovery_v1.jwk, "recovery_v1", binding);
  assert.deepEqual(openOfflineDataKey(envelope, keys.recovery, binding), dataKey);
  for (const altered of [{ ...binding, ownerUserId: randomUUID() }, { ...binding, purpose: "eopd:offline-vault-recovery:v1" }]) {
    assert.throws(() => openOfflineDataKey(envelope, keys.recovery, altered));
  }
  assert.throws(() => openOfflineDataKey({ ...envelope, tag: randomBytes(16).toString("base64url") }, keys.recovery, binding));
  assert.throws(() => openOfflineDataKey(envelope, { keys: {} }, binding));
  const current = testKeys().recovery;
  current.keys.recovery_old = keys.recovery.keys.recovery_v1;
  current.keys.recovery_v1 = keys.recovery.keys.recovery_v1;
  assert.deepEqual(openOfflineDataKey(envelope, current, binding), dataKey);
});

test("recovery key wrapping interoperates with browser ECDH, HKDF and AES-GCM", async () => {
  const pair = await webcrypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const exported = await webcrypto.subtle.exportKey("jwk", pair.publicKey);
  const jwk = { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y };
  const dataKey = randomBytes(32);
  const binding = { purpose: "eopd:offline-vault-recovery:v1", challengeId: randomUUID() };
  const envelope = sealOfflineDataKey(dataKey, jwk, "challenge", binding);
  const epk = await webcrypto.subtle.importKey("jwk", envelope.epk, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = await webcrypto.subtle.deriveBits({ name: "ECDH", public: epk }, pair.privateKey, 256);
  const hkdf = await webcrypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  const key = await webcrypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: Buffer.from(envelope.salt, "base64url"), info: Buffer.from(canonicalJson(binding)) }, hkdf,
    { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const plaintext = await webcrypto.subtle.decrypt({ name: "AES-GCM", iv: Buffer.from(envelope.iv, "base64url"),
    additionalData: Buffer.from(canonicalJson({ v: 1, kid: envelope.kid, binding })), tagLength: 128 }, key,
  Buffer.concat([Buffer.from(envelope.ciphertext, "base64url"), Buffer.from(envelope.tag, "base64url")]));
  assert.deepEqual(Buffer.from(plaintext), dataKey);
});
