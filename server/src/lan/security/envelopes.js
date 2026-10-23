import { createHash, createPublicKey, randomBytes, sign, verify, createCipheriv, createDecipheriv } from "node:crypto";
import { canonical } from "../../../../shared/lanProtocol.js";
export { canonical };
export const hash = value => createHash("sha256").update(value).digest("hex");
export const randomSecret = () => randomBytes(32).toString("base64url");
export function signEnvelope(payload, signer) {
  if (signer.privateKey.asymmetricKeyType !== "ed25519") throw new Error("Ed25519 signing key required.");
  const data = { ...payload, keyId: signer.keyId, protocolVersion: 1 };
  return { payload: data, signature: sign(null, Buffer.from(canonical(data)), signer.privateKey).toString("base64url") };
}
export function verifyEnvelope(envelope, keys, expected, now) {
  const p = envelope?.payload, key = keys.get(p?.keyId);
  if (!key || key.publicKey.asymmetricKeyType !== "ed25519" || p.protocolVersion !== 1 ||
      !Number.isSafeInteger(p.issuedAt) || !Number.isSafeInteger(p.expiresAt) ||
      p.issuedAt > now || p.expiresAt <= now || p.expiresAt <= p.issuedAt ||
      p.expiresAt - p.issuedAt > 43200000 || now < key.notBefore || p.issuedAt < key.notBefore || p.expiresAt > key.notAfter ||
      Object.entries(expected).some(([name, value]) => p[name] !== value) ||
      typeof envelope.signature !== "string" || envelope.signature.length > 200 ||
      !verify(null, Buffer.from(canonical(p)), key.publicKey, Buffer.from(envelope.signature, "base64url"))) {
    throw new Error("Invalid, expired or incompatible signed envelope.");
  }
  return p;
}
export function deviceKey(jwk) {
  if (!jwk || jwk.kty !== "EC" || jwk.crv !== "P-256" || jwk.d || typeof jwk.x !== "string" || typeof jwk.y !== "string") {
    throw new Error("Public P-256 device key required.");
  }
  const publicJwk = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
  return { publicJwk, key: createPublicKey({ key: publicJwk, format: "jwk" }), thumbprint: hash(canonical(publicJwk)) };
}
export function verifyDevice(jwk, payload, signature) {
  if (typeof signature !== "string" || signature.length > 150 || !verify("sha256", Buffer.from(canonical(payload)),
    { key: deviceKey(jwk).key, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))) throw new Error("Device proof required.");
}
export function encryptStorage(value, key, aad) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error("Dedicated 32-byte storage key required.");
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad));
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(canonical(value));
  return Buffer.concat([iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
}
export function decryptStorage(bytes, key, aad) {
  const data = Buffer.from(bytes);
  if (data.length < 28) throw new Error("Invalid encrypted storage.");
  const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
  decipher.setAAD(Buffer.from(aad)); decipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]);
}
