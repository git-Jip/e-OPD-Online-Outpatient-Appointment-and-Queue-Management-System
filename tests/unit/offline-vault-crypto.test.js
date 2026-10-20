import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { decryptVaultRecord, encryptVaultRecord, importDataKey, importInstallationKey, randomBytes, sealRecoveryKey,
  signOfflineMessage, unwrapVaultKey, wrapVaultKey, createInstallationKey } from "../../client/src/offline/vaultCrypto.js";
import { openOfflineDataKey, escrowBinding } from "../../server/src/security/offlineRecoveryCrypto.js";
import { verifyInstallationProof } from "../../server/src/security/offlineGrantCrypto.js";
import { testKeys } from "../../server/tests/unit/support/offline-crypto-fixtures.js";

const identity = () => ({ ownerUserId: randomUUID(), deviceId: randomUUID(), vaultId: randomUUID() });
const phrase = "four unrelated words for clinic";

test("real vault encryption binds exact owner/device/vault/record/type and uses fresh IVs", async () => {
  const id = identity();
  const raw = randomBytes(32);
  const key = await importDataKey(raw);
  assert.equal(key.extractable, false);
  const value = { diagnosis: "Synthetic retained diagnosis", paperReference: "PAPER-PRIVATE" };
  const a = await encryptVaultRecord(key, id, "record-1", "capture", value);
  const b = await encryptVaultRecord(key, id, "record-1", "capture", value);
  assert.notEqual(a.iv, b.iv);
  assert.equal(JSON.stringify(a).includes("Synthetic"), false);
  assert.deepEqual(await decryptVaultRecord(key, id, "record-1", "capture", a), value);
  for (const field of Object.keys(id)) await assert.rejects(decryptVaultRecord(key, { ...id, [field]: randomUUID() }, "record-1", "capture", a));
  await assert.rejects(decryptVaultRecord(key, id, "record-2", "capture", a));
  await assert.rejects(decryptVaultRecord(key, id, "record-1", "snapshot", a));
  await assert.rejects(decryptVaultRecord(key, id, "record-1", "capture", { ...a, ciphertext: `${a.ciphertext.slice(0, -2)}AA` }));
  await assert.rejects(decryptVaultRecord(key, id, "record-1", "capture", { ...a, v: 2 }));
});

test("salted PBKDF2 never lowers the 600k floor; wrong phrase and changed parameters fail", async () => {
  const id = identity();
  const raw = randomBytes(32);
  const started = performance.now();
  const wrapper = await wrapVaultKey(raw, phrase, id);
  assert.equal(wrapper.iterations, 600000);
  console.log(`PBKDF2 600k desktop fixture: ${Math.round(performance.now() - started)} ms (not a physical-device qualification)`);
  assert.deepEqual(await unwrapVaultKey(wrapper, phrase, id), raw);
  await assert.rejects(unwrapVaultKey(wrapper, "a different phrase entirely", id));
  await assert.rejects(unwrapVaultKey({ ...wrapper, iterations: 599999 }, phrase, id));
  await assert.rejects(unwrapVaultKey(wrapper, phrase, identity()));
  await assert.rejects(wrapVaultKey(raw, "too short", id));
  const replacement = await wrapVaultKey(raw, "replacement unrelated phrase words", id);
  assert.deepEqual(await unwrapVaultKey(replacement, "replacement unrelated phrase words", id), raw);
  assert.deepEqual(await unwrapVaultKey(wrapper, phrase, id), raw, "creating a replacement must not mutate the old wrapper");
  assert.equal(JSON.stringify(wrapper).includes(phrase), false);
});

test("browser installation proof and escrow are interoperable with the server", async () => {
  const id = identity();
  const pair = await createInstallationKey();
  const signingKey = await importInstallationKey(pair.privateJwk);
  assert.equal(signingKey.extractable, false);
  const message = { purpose: "eopd:offline:enroll", nonce: randomUUID() };
  verifyInstallationProof(pair.publicKey, message, await signOfflineMessage(signingKey, message));
  const keys = testKeys();
  const raw = randomBytes(32);
  const binding = escrowBinding({ ...id, envelopeVersion: 1 });
  const envelope = await sealRecoveryKey(raw, keys.recovery.keys.recovery_v1.jwk, "recovery_v1", binding);
  assert.deepEqual(openOfflineDataKey(envelope, keys.recovery, binding), Buffer.from(raw));
});
