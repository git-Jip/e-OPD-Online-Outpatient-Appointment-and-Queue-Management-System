import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import {
  automaticHandoffDeadline,
  createRegistrationHandoff,
  verifyRegistrationHandoff,
} from "../../src/security/patientRegistrationHandoff.js";
import {
  generatePairingCode,
  hashPairingCode,
  normalizePairingCode,
  pairingSecretKey,
  pairingStatus,
  PAIRING_ALPHABET,
} from "../../src/security/patientAccountPairingCode.js";

assert.equal(PAIRING_ALPHABET.length, 32);
assert.equal(generatePairingCode(() => 31), "ZZZZ-ZZZZ-ZZZZ");
for (let index = 0; index < 32; index += 1) {
  assert.equal(generatePairingCode(() => index).replaceAll("-", ""), PAIRING_ALPHABET[index].repeat(12));
}

const grouped = generatePairingCode();
assert.match(grouped, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){2}$/);
assert.equal(normalizePairingCode("abcd-efgh-jkmn"), "ABCDEFGHJKMN");
assert.equal(normalizePairingCode("abcd efgh jkmn"), "ABCDEFGHJKMN");
for (const invalid of ["", "ABCDEFGHIJK", "ABCDEFGHIJKLM", "ABCD-EFGH-IJKL", "ABCD/EFGH/JKLM", "ABCD_EFGH_JKLM", 123]) {
  assert.equal(normalizePairingCode(invalid), null);
}

const key = pairingSecretKey("a".repeat(64));
assert.equal(key.length, 32);
assert.match(hashPairingCode("ABCDEFGHJKMN", key), /^[0-9a-f]{64}$/);
assert.notEqual(hashPairingCode("ABCDEFGHJKMN", key), createHmac("sha256", key).update("ABCDEFGHJKMN").digest("hex"));
assert.notEqual(hashPairingCode("ABCDEFGHJKMN", key), hashPairingCode("ABCDEFGHJKMP", key));
for (const invalid of [undefined, "", "a".repeat(63), "z".repeat(64)]) {
  assert.throws(() => pairingSecretKey(invalid), { statusCode: 503 });
}

const registration = {
  appointmentId: randomUUID(), patientId: randomUUID(), staffUserId: randomUUID(),
  createdAt: new Date("2026-10-08T00:00:00.000Z"),
};
const handoff = createRegistrationHandoff(registration, "a".repeat(64));
assert.deepEqual(verifyRegistrationHandoff(handoff.proof, "a".repeat(64)), registration);
assert.equal(handoff.expiresAt.toISOString(), "2026-10-08T00:15:00.000Z");
assert.equal(automaticHandoffDeadline(registration.createdAt).getTime(), handoff.expiresAt.getTime());
assert.throws(() => verifyRegistrationHandoff(handoff.proof + "A", "a".repeat(64)), { statusCode: 409 });
assert.throws(() => verifyRegistrationHandoff(handoff.proof, "b".repeat(64)), { statusCode: 409 });
assert.equal(handoff.proof.includes(registration.appointmentId), false);

const now = new Date("2026-10-06T00:00:00Z");
const base = { expiresAt: new Date("2026-10-06T00:05:00Z") };
assert.equal(pairingStatus(base, now), "ISSUED");
assert.equal(pairingStatus({ ...base, boundAt: now }, now), "BOUND");
assert.equal(pairingStatus(base, base.expiresAt), "EXPIRED");
assert.equal(pairingStatus({ ...base, cancelledAt: now }, base.expiresAt), "CANCELLED");
assert.equal(pairingStatus({ ...base, consumedAt: now }, base.expiresAt), "CONSUMED");
console.log("Patient account pairing code checks passed.");
