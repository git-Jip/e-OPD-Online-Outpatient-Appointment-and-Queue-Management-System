import { assertGrantPayload, assertPublicP256, canonicalJson } from "../../../shared/offlineProtocol.js";

function decode(value, maximum) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value) || value.length > maximum) throw new Error("Invalid offline grant encoding.");
  const bytes = Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
  const roundTrip = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join("")).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  if (roundTrip !== value) throw new Error("Invalid offline grant encoding.");
  return bytes;
}

// Trust keys obtained through the authenticated online API, never keys carried
// by the grant. Every caller supplies its locally sealed identity and manifest.
export async function verifyOfflineGrant(token, trustedKeys, expected, { now = new Date(), allowExpired = false } = {}) {
  if (!token || Object.keys(token).sort().join(",") !== "alg,kid,payload,signature,v"
      || token.v !== 1 || token.alg !== "ES256" || !Object.hasOwn(trustedKeys, token.kid)) throw new Error("Unsupported offline grant.");
  const bytes = decode(token.payload, 350000);
  const signature = decode(token.signature, 86);
  if (signature.length !== 64) throw new Error("Invalid offline grant signature.");
  const key = await crypto.subtle.importKey("jwk", assertPublicP256(trustedKeys[token.kid]), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  if (!await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, signature, bytes)) throw new Error("Invalid offline grant signature.");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const payload = assertGrantPayload(JSON.parse(text));
  if (canonicalJson(payload) !== text || payload.signingKeyId !== token.kid) throw new Error("Invalid offline grant bytes.");
  for (const field of ["ownerUserId", "deviceId", "installationId", "keyThumbprint", "vaultId", "role", "doctorId", "queueSessionId", "manifestHash"]) {
    if (!Object.hasOwn(expected, field) || payload[field] !== expected[field]) throw new Error("Offline grant does not match this vault.");
  }
  if (!(now instanceof Date) || !Number.isFinite(now.getTime()) || Date.parse(payload.issuedAt) > now.getTime()
      || (!allowExpired && Date.parse(payload.expiresAt) <= now.getTime())) throw new Error("Offline grant is not currently usable.");
  return payload;
}
