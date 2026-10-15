import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  acceptedTotpStep,
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  normalizeRecoveryCode,
  readMfaKey,
  totpAtStep,
  totpEnrollmentUri,
} from "../../src/security/applicationMfaCrypto.js";
import { consumeRecoveryCode } from "../../src/security/applicationMfaRecovery.js";

const keyHex = "9a".repeat(32);
const key = Buffer.from(keyHex, "hex");
const userId = randomUUID();
const otherUserId = randomUUID();
const rfcSecret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

test("an independent 32-byte MFA key is required", () => {
  assert.deepEqual(readMfaKey({ MFA_ENCRYPTION_KEY: keyHex }), key);
  for (const config of [
    {},
    { MFA_ENCRYPTION_KEY: "short" },
    { MFA_ENCRYPTION_KEY: keyHex, JWT_SECRET: keyHex },
    { MFA_ENCRYPTION_KEY: keyHex, BACKUP_ENCRYPTION_KEY: keyHex },
  ]) {
    assert.throws(() => readMfaKey(config), { statusCode: 503 });
  }
});

test("TOTP matches published SHA-1 RFC 6238 vectors", () => {
  for (const [seconds, expected] of [
    [59, "94287082"],
    [1111111109, "07081804"],
    [1111111111, "14050471"],
    [1234567890, "89005924"],
    [2000000000, "69279037"],
    [20000000000, "65353130"],
  ]) {
    assert.equal(totpAtStep(rfcSecret, Math.floor(seconds / 30), 8), expected);
  }
});

test("TOTP accepts bounded clock drift and rejects replayed time steps", () => {
  const code = totpAtStep(rfcSecret, 1);
  assert.equal(acceptedTotpStep(rfcSecret, code, { nowMs: 59_000 }), 1);
  assert.equal(acceptedTotpStep(rfcSecret, code, {
    nowMs: 59_000, lastAcceptedStep: 1n,
  }), null);
  assert.equal(acceptedTotpStep(rfcSecret, code, { nowMs: 89_000 }), 1);
  assert.equal(acceptedTotpStep(rfcSecret, code, { nowMs: 120_000 }), null);
  assert.equal(acceptedTotpStep(rfcSecret, "12345", { nowMs: 59_000 }), null);
});

test("new secrets produce usable authenticator URIs", () => {
  const secret = generateTotpSecret();
  assert.match(secret, /^[A-Z2-7]{32}$/);
  const uri = new URL(totpEnrollmentUri(secret, "staff@example.com"));
  assert.equal(uri.protocol, "otpauth:");
  assert.equal(uri.searchParams.get("secret"), secret);
  assert.equal(uri.searchParams.get("period"), "30");
});

test("factor encryption binds ciphertext to the right user and key", () => {
  const envelope = encryptTotpSecret(rfcSecret, userId, key);
  assert.equal(envelope.includes(rfcSecret), false);
  assert.equal(decryptTotpSecret(envelope, userId, key), rfcSecret);
  assert.throws(() => decryptTotpSecret(envelope, otherUserId, key), {
    statusCode: 503,
  });
  assert.throws(() => decryptTotpSecret(envelope, userId, Buffer.alloc(32)), {
    statusCode: 503,
  });
  assert.throws(() => decryptTotpSecret(`${envelope}x`, userId, key), {
    statusCode: 503,
  });
});

test("recovery codes are random, normalized, and bound to the user", () => {
  const codes = generateRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  for (const code of codes) {
    assert.match(code, /^[A-Z2-7]{4}(-[A-Z2-7]{4}){3}$/);
    assert.equal(normalizeRecoveryCode(code.toLowerCase()), code.replaceAll("-", ""));
  }
  const digest = hashRecoveryCode(codes[0], userId, key);
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.equal(digest.includes(normalizeRecoveryCode(codes[0])), false);
  assert.notEqual(digest, hashRecoveryCode(codes[0], otherUserId, key));
  assert.notEqual(digest, hashRecoveryCode(codes[0], userId, Buffer.alloc(32)));
});

test("a conditional recovery-code update consumes a code once", async () => {
  const code = generateRecoveryCodes(1)[0];
  const digest = hashRecoveryCode(code, userId, key);
  const stored = { userId, codeHash: digest, usedAt: null };
  const store = {
    async updateMany({ where, data }) {
      if (where.userId !== stored.userId ||
          where.codeHash !== stored.codeHash ||
          where.usedAt !== null || stored.usedAt !== null) {
        return { count: 0 };
      }
      stored.usedAt = data.usedAt;
      return { count: 1 };
    },
  };
  const results = await Promise.all([
    consumeRecoveryCode(store, { code, userId, key }),
    consumeRecoveryCode(store, { code, userId, key }),
  ]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.equal(await consumeRecoveryCode(store, { code: "wrong", userId, key }), false);
  assert.ok(stored.usedAt instanceof Date);
});
