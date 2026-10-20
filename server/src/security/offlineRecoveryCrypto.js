import { createCipheriv, createDecipheriv, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from "node:crypto";
import { z } from "zod";
import { assertPublicP256, canonicalJson } from "../../../shared/offlineProtocol.js";
import { AppError } from "../common/utils/AppError.js";

const b64 = (bytes) => z.string().length(Math.ceil(bytes * 4 / 3)).regex(/^[A-Za-z0-9_-]+$/).refine((s) => Buffer.from(s, "base64url").length === bytes && Buffer.from(s, "base64url").toString("base64url") === s);
export const recoveryEnvelopeSchema = z.object({
  v: z.literal(1), kid: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  epk: z.object({ kty: z.literal("EC"), crv: z.literal("P-256"), x: b64(32), y: b64(32) }).strict(),
  salt: b64(32), iv: b64(12), ciphertext: b64(32), tag: b64(16),
}).strict();

function wrappingKey(privateKey, publicJwk, salt, binding) {
  const secret = diffieHellman({ privateKey, publicKey: createPublicKey({ key: assertPublicP256(publicJwk), format: "jwk" }) });
  try { return Buffer.from(hkdfSync("sha256", secret, salt, Buffer.from(canonicalJson(binding)), 32)); }
  finally { secret.fill(0); }
}

// ECDH P-256 + HKDF-SHA256 + AES-256-GCM. Domain and exact vault/challenge
// identity are authenticated, so envelopes cannot move across owners/purposes.
export function sealOfflineDataKey(dataKey, recipientPublicJwk, kid, binding) {
  if (!Buffer.isBuffer(dataKey) || dataKey.length !== 32) throw new Error("A 256-bit vault key is required.");
  const ephemeral = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const salt = randomBytes(32);
  const iv = randomBytes(12);
  const key = wrappingKey(ephemeral.privateKey, recipientPublicJwk, salt, binding);
  try {
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(canonicalJson({ v: 1, kid, binding })));
    return { v: 1, kid, epk: ephemeral.publicKey.export({ format: "jwk" }), salt: salt.toString("base64url"), iv: iv.toString("base64url"),
      ciphertext: Buffer.concat([cipher.update(dataKey), cipher.final()]).toString("base64url"), tag: cipher.getAuthTag().toString("base64url") };
  } finally { key.fill(0); }
}

export function openOfflineDataKey(rawEnvelope, keys, binding) {
  let key;
  try {
    const envelope = recoveryEnvelopeSchema.parse(rawEnvelope);
    const recipient = keys?.keys[envelope.kid];
    if (!recipient?.privateKey) throw new Error("Unknown recovery key.");
    key = wrappingKey(recipient.privateKey, envelope.epk, Buffer.from(envelope.salt, "base64url"), binding);
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(envelope.iv, "base64url"));
    decipher.setAAD(Buffer.from(canonicalJson({ v: 1, kid: envelope.kid, binding })));
    decipher.setAuthTag(Buffer.from(envelope.tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, "base64url")), decipher.final()]);
  } catch {
    throw new AppError("The recovery envelope cannot be opened. Existing work has been preserved.", 409, { code: "OFFLINE_RECOVERY_ENVELOPE_UNAVAILABLE" });
  } finally { key?.fill(0); }
}

export const escrowBinding = ({ ownerUserId, deviceId, vaultId, envelopeVersion }) => ({
  purpose: "eopd:offline-vault-escrow:v1", ownerUserId, deviceId, vaultId, envelopeVersion,
});
