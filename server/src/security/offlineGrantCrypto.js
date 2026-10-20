import { createHash, createPublicKey, sign, verify } from "node:crypto";
import { assertGrantPayload, assertPublicP256, canonicalJson } from "../../../shared/offlineProtocol.js";
import { AppError } from "../common/utils/AppError.js";

export { canonicalJson };
export const offlineDigest = (value) => createHash("sha256").update(canonicalJson(value)).digest("hex");

export function verifyInstallationProof(publicJwk, message, signature) {
  try {
    if (typeof signature !== "string" || !/^[A-Za-z0-9_-]{86}$/.test(signature)) throw new Error("Invalid signature.");
    const bytes = Buffer.from(signature, "base64url");
    if (bytes.toString("base64url") !== signature || bytes.length !== 64
        || !verify("sha256", Buffer.from(canonicalJson(message)), {
          key: createPublicKey({ key: assertPublicP256(publicJwk), format: "jwk" }), dsaEncoding: "ieee-p1363",
        }, bytes)) throw new Error("Invalid proof.");
  } catch {
    throw new AppError("The installation proof is invalid.", 403, { code: "OFFLINE_DEVICE_PROOF_INVALID" });
  }
}

export function signOfflineGrant(payload, signingKeys) {
  const key = signingKeys.keys[payload.signingKeyId];
  if (!key?.privateKey) throw new AppError("Offline grant signing is unavailable.", 503);
  const bytes = Buffer.from(canonicalJson(assertGrantPayload(payload)));
  return { v: 1, alg: "ES256", kid: payload.signingKeyId, payload: bytes.toString("base64url"),
    signature: sign("sha256", bytes, { key: key.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url") };
}
