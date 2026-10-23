import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { canonical, signEnvelope, verifyEnvelope, deviceKey, verifyDevice, encryptStorage, decryptStorage } from "../../src/lan/security/envelopes.js";
import { clinicAccessBounds, createAccessClock } from "../../src/lan/security/clock.js";

test("purpose/key/lifetime-bound signatures and exact device possession reject substitution", () => {
  const pair = generateKeyPairSync("ed25519"), now = Date.parse("2026-10-21T02:00:00Z");
  const signer = { ...pair, keyId: "cloud-test", notBefore: now - 1000, notAfter: now + 43200000 };
  const keys = new Map([[signer.keyId, { ...signer }]]);
  const payload = { kind: "STAFF_CAPABILITY", audience: "https://clinic.test", issuedAt: now, expiresAt: now + 10000, serverId: "one" };
  const envelope = signEnvelope(payload, signer);
  assert.equal(verifyEnvelope(envelope, keys, { kind: payload.kind, audience: payload.audience }, now).serverId, "one");
  for (const change of [{ kind: "SNAPSHOT" }, { audience: "https://wrong.test" }, { serverId: "two" }, { protocolVersion: 2 }]) {
    assert.throws(() => verifyEnvelope({ ...envelope, payload: { ...envelope.payload, ...change } }, keys, { kind: payload.kind }, now));
  }
  assert.throws(() => verifyEnvelope(envelope, keys, { kind: "SNAPSHOT" }, now));
  assert.throws(() => verifyEnvelope(envelope, new Map(), {}, now));
  assert.throws(() => verifyEnvelope(envelope, keys, {}, payload.expiresAt));
  assert.throws(() => canonical({ ignored: undefined }));
  const device = generateKeyPairSync("ec", { namedCurve: "prime256v1" }), other = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const proof = sign("sha256", Buffer.from(canonical(payload)), { key: device.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
  verifyDevice(device.publicKey.export({ format: "jwk" }), payload, proof);
  assert.throws(() => verifyDevice(other.publicKey.export({ format: "jwk" }), payload, proof));
  assert.throws(() => deviceKey(device.privateKey.export({ format: "jwk" })));
});

test("encrypted storage authenticates purpose/scope and rejects tampering", () => {
  const key = randomBytes(32), bytes = encryptStorage({ synthetic: "record" }, key, "scope:one");
  assert.deepEqual(JSON.parse(decryptStorage(bytes, key, "scope:one")), { synthetic: "record" });
  assert.throws(() => decryptStorage(bytes, key, "scope:two"));
  const tampered = Buffer.from(bytes); tampered[15] ^= 1;
  assert.throws(() => decryptStorage(tampered, key, "scope:one"));
  assert.throws(() => encryptStorage({}, Buffer.alloc(16), "scope:one"));
});

test("daily access ends at 12h or Manila midnight; rollback, suspend and restart invalidate time", () => {
  const morning = Date.parse("2026-10-21T00:00:00Z"), late = Date.parse("2026-10-21T15:59:00Z");
  assert.equal(clinicAccessBounds(morning).expiresAt, morning + 43200000);
  assert.equal(clinicAccessBounds(late).expiresAt, Date.parse("2026-10-21T16:00:00Z"));
  let wall = morning, mono = 100;
  const clock = createAccessClock({ wall: () => wall, monotonic: () => mono });
  assert.throws(() => clock.now());
  clock.anchor(morning, 100);
  wall += 1000; mono += 1000;
  assert.deepEqual(clock.now(), { earliest: morning + 1000, latest: morning + 1101 });
  wall -= 3000;
  assert.throws(() => clock.now());
  wall = morning; mono = 0; clock.anchor(morning, 0);
  mono += 6000; wall += 6000;
  assert.throws(() => clock.now());
  assert.throws(() => clock.anchor(wall, 2001));
  assert.throws(() => createAccessClock().now());
});
