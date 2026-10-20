import { createPrivateKey, createPublicKey } from "node:crypto";
import { z } from "zod";
import { AppError } from "../common/utils/AppError.js";

const kid = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const ringSchema = z.object({ activeKid: kid, keys: z.array(z.object({
  kid, privateKeyPem: z.string().min(80).max(8192).optional(), publicKeyPem: z.string().min(80).max(8192).optional(),
}).strict()).min(1).max(20) }).strict();

function readRing(value, requireActivePrivate) {
  if (!value) return null;
  const parsed = ringSchema.parse(JSON.parse(value));
  const keys = Object.create(null);
  for (const entry of parsed.keys) {
    if (Object.hasOwn(keys, entry.kid)) throw new Error("Duplicate offline key ID.");
    const privateKey = entry.privateKeyPem ? createPrivateKey(entry.privateKeyPem) : null;
    const publicKey = entry.publicKeyPem ? createPublicKey(entry.publicKeyPem) : privateKey && createPublicKey(privateKey);
    if (!publicKey || publicKey.asymmetricKeyType !== "ec" || publicKey.asymmetricKeyDetails.namedCurve !== "prime256v1"
        || (privateKey && !createPublicKey(privateKey).export({ type: "spki", format: "der" }).equals(publicKey.export({ type: "spki", format: "der" })))) {
      throw new Error("Offline keys must be matching P-256 keys.");
    }
    const jwk = publicKey.export({ format: "jwk" });
    keys[entry.kid] = { privateKey, publicKey, jwk };
  }
  if (!keys[parsed.activeKid] || (requireActivePrivate && !keys[parsed.activeKid].privateKey)) throw new Error("The active offline key is missing.");
  return { activeKid: parsed.activeKid, keys };
}

export function readOfflineKeys(config = process.env) {
  try {
    const signing = readRing(config.OFFLINE_GRANT_KEYS, false);
    const recovery = readRing(config.OFFLINE_RECOVERY_KEYS, true);
    if (signing && recovery) {
      const signingBytes = Object.values(signing.keys).map((k) => k.publicKey.export({ type: "spki", format: "der" }).toString("base64"));
      if (Object.values(recovery.keys).some((k) => signingBytes.includes(k.publicKey.export({ type: "spki", format: "der" }).toString("base64")))) throw new Error("Offline key purposes must be separate.");
    }
    if (config.EOPD_OFFLINE_CLINIC_RELEASE === "enabled" && (!signing?.keys[signing.activeKid].privateKey || !recovery)) throw new Error("Offline preparation requires signing and recovery keys.");
    return { signing, recovery };
  } catch {
    // Do not surface parser errors, PEM contents or Zod inputs in startup logs.
    throw new AppError("Offline signing/recovery configuration is invalid.", 503);
  }
}
