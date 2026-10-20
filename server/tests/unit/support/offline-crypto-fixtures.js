import { generateKeyPairSync, sign } from "node:crypto";
import { readOfflineKeys } from "../../../src/config/offlineKeys.js";
import { canonicalJson } from "../../../src/security/offlineGrantCrypto.js";

export const keyPair = () => generateKeyPairSync("ec", { namedCurve: "prime256v1" });
export const proof = (pair, message) => sign("sha256", Buffer.from(canonicalJson(message)), { key: pair.privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
export function testKeyConfig(signing = keyPair(), recovery = keyPair()) {
  const ring = (kid, pair) => JSON.stringify({ activeKid: kid, keys: [{ kid, privateKeyPem: pair.privateKey.export({ type: "pkcs8", format: "pem" }) }] });
  return { EOPD_OFFLINE_CLINIC_RELEASE: "enabled", OFFLINE_GRANT_KEYS: ring("signing_v1", signing), OFFLINE_RECOVERY_KEYS: ring("recovery_v1", recovery) };
}
export const testKeys = () => readOfflineKeys(testKeyConfig());
