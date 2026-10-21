import { randomUUID, generateKeyPairSync, sign } from "node:crypto";
import { legacyFixture, insert } from "./lan-fixtures.js";
import { canonical, deviceKey, signEnvelope, hash } from "../../../src/lan/security/envelopes.js";
import { clinicAccessBounds } from "../../../src/lan/security/clock.js";

export const testSigner = (keyId, now = Date.now()) => ({ ...generateKeyPairSync("ed25519"), keyId,
  notBefore: now - 60000, notAfter: now + 86400000 });
export const deviceSign = (device, payload) => sign("sha256", Buffer.from(canonical(payload)), {
  key: device.privateKey, dsaEncoding: "ieee-p1363",
}).toString("base64url");

export async function accessFixture(db, now = Date.now(), origin = "https://clinic.test") {
  const ids = await legacyFixture(db.client), signer = testSigner("cloud-test", now), appliance = testSigner("appliance-test", now);
  const device = generateKeyPairSync("ec", { namedCurve: "prime256v1" }), publicKey = device.publicKey.export({ format: "jwk" });
  const serverId = randomUUID(), scopeId = randomUUID(), deviceId = randomUUID(), session = `sess_${randomUUID()}`;
  const permissionId = randomUUID(), at = new Date(now);
  await db.client.query('UPDATE "User" SET "firebaseUid" = $2 WHERE id = $1', [ids.user, `clerk:test_${ids.user}`]);
  await insert(db.client, "Permission", { id: permissionId, code: "DOCTOR_MODULE_ACCESS", name: "Fixture module", updatedAt: at });
  await insert(db.client, "RolePermission", { roleId: ids.role, permissionId });
  await insert(db.client, "UserMfaFactor", { userId: ids.user, secretEnvelope: "SYNTHETIC-NEVER-EXPORT", confirmedAt: at.toISOString(), updatedAt: at.toISOString() });
  await insert(db.client, "UserMfaSession", { id: randomUUID(), userId: ids.user, clerkSessionId: session, factorVersion: 1,
    verifiedAt: at.toISOString(), stepUpAt: at.toISOString(), expiresAt: new Date(now + 3600000).toISOString() });
  await insert(db.client, "LanServer", { id: serverId, installationId: randomUUID(), publicKeyId: appliance.keyId,
    publicKey: appliance.publicKey.export({ format: "jwk" }), localOrigin: origin });
  await insert(db.client, "LanClinicScope", { id: scopeId, doctorId: ids.doctor, clinicDate: clinicAccessBounds(now).clinicDate, serverId });
  const challenge = signEnvelope({ id: randomUUID(), kind: "PREPARE_DEVICE", issuer: serverId, audience: "eopd-cloud", origin,
    serverId, doctorId: ids.doctor, deviceId, deviceKeyHash: deviceKey(publicKey).thumbprint,
    nonce: randomUUID(), issuedAt: now, expiresAt: now + 120000 }, appliance);
  const prepare = { actorId: ids.user, clerkSessionId: session, challenge, devicePublicKey: publicKey,
    deviceProof: deviceSign(device, challenge.payload), selectedPatientIds: [ids.patient] };
  const redeem = code => ({ code, proof: signEnvelope({ kind: "HANDOFF_REDEEM", issuer: serverId, audience: "eopd-cloud", serverId,
    codeHash: hash(code), challengeHash: hash(canonical(challenge)), requestNonce: randomUUID(), issuedAt: now, expiresAt: now + 30000 }, appliance),
    deviceProof: deviceSign(device, { kind: "REDEEM_DEVICE", codeHash: hash(code), challengeHash: hash(canonical(challenge)), serverId }) });
  return { ids, signer, appliance, device, publicKey, serverId, scopeId, deviceId, session, challenge, prepare, redeem };
}
