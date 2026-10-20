import { assertPublicP256, canonicalJson } from "../../../shared/offlineProtocol.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
export const VAULT_FORMAT = 1;
export const PASSPHRASE_ITERATIONS = 600_000;
export const MINIMUM_PASSPHRASE_LENGTH = 16;
export const randomBytes = (size) => crypto.getRandomValues(new Uint8Array(size));
export const base64url = (bytes) => btoa(Array.from(new Uint8Array(bytes), (b) => String.fromCharCode(b)).join(""))
  .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
export function fromBase64url(value, maximum = 3_000_000) {
  if (typeof value !== "string" || value.length > maximum || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid vault encoding.");
  const result = Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
  if (base64url(result) !== value) throw new Error("Invalid vault encoding.");
  return result;
}

export function vaultIdentity(identity) {
  const fields = ["ownerUserId", "deviceId", "vaultId"];
  if (!identity || fields.some((key) => !/^[0-9a-f-]{36}$/i.test(identity[key]))) throw new Error("Invalid vault identity.");
  return Object.fromEntries(fields.map((key) => [key, identity[key]]));
}
const aad = (identity, recordId, type) => ({ v: 1, purpose: "eopd:offline-record", ...vaultIdentity(identity), recordId, type });
export const importDataKey = (raw) => {
  if (new Uint8Array(raw).byteLength !== 32) throw new Error("Invalid vault key size.");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
};

export async function encryptVaultRecord(key, identity, recordId, type, value) {
  const iv = randomBytes(12);
  const bytes = encoder.encode(canonicalJson(value));
  if (bytes.byteLength > 2_097_152) throw new Error("Vault record is too large.");
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(canonicalJson(aad(identity, recordId, type))), tagLength: 128 }, key, bytes);
  return { v: 1, alg: "A256GCM", iv: base64url(iv), ciphertext: base64url(ciphertext) };
}

export async function decryptVaultRecord(key, identity, recordId, type, envelope) {
  if (!envelope || Object.keys(envelope).sort().join(",") !== "alg,ciphertext,iv,v" || envelope.v !== 1 || envelope.alg !== "A256GCM") throw new Error("Unsupported vault encryption.");
  const iv = fromBase64url(envelope.iv, 16);
  if (iv.length !== 12) throw new Error("Invalid vault IV.");
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(canonicalJson(aad(identity, recordId, type))), tagLength: 128 },
    key, fromBase64url(envelope.ciphertext));
  try { return JSON.parse(decoder.decode(plaintext)); }
  finally { new Uint8Array(plaintext).fill(0); }
}

function validatePhrase(phrase) {
  if (typeof phrase !== "string" || Array.from(phrase).length < MINIMUM_PASSPHRASE_LENGTH || Array.from(phrase).length > 128 || phrase.trim().length < MINIMUM_PASSPHRASE_LENGTH) {
    throw new Error("Use an offline passphrase of 16–128 characters. Four unrelated words are easier to remember.");
  }
}
async function deriveWrappingKey(phrase, salt, iterations) {
  validatePhrase(phrase);
  if (salt.length !== 16 || !Number.isInteger(iterations) || iterations < PASSPHRASE_ITERATIONS || iterations > 2_000_000) throw new Error("Unsupported passphrase work parameters.");
  const bytes = encoder.encode(phrase);
  try {
    const base = await crypto.subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  } finally { bytes.fill(0); }
}

export async function wrapVaultKey(rawKey, phrase, identity) {
  if (new Uint8Array(rawKey).byteLength !== 32) throw new Error("Invalid vault key.");
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const parameters = { v: 1, kdf: "PBKDF2", hash: "SHA-256", iterations: PASSPHRASE_ITERATIONS, salt: base64url(salt) };
  const key = await deriveWrappingKey(phrase, salt, parameters.iterations);
  const binding = { purpose: "eopd:offline-passphrase:v1", ...vaultIdentity(identity), parameters };
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(canonicalJson(binding)), tagLength: 128 }, key, rawKey);
  return { ...parameters, iv: base64url(iv), ciphertext: base64url(encrypted) };
}

export async function unwrapVaultKey(wrapper, phrase, identity) {
  if (!wrapper || Object.keys(wrapper).sort().join(",") !== "ciphertext,hash,iterations,iv,kdf,salt,v"
      || wrapper.v !== 1 || wrapper.kdf !== "PBKDF2" || wrapper.hash !== "SHA-256") throw new Error("Unsupported vault wrapper.");
  const { iv, ciphertext, ...parameters } = wrapper;
  const decodedIv = fromBase64url(iv, 16);
  if (decodedIv.length !== 12) throw new Error("Invalid wrapping IV.");
  const key = await deriveWrappingKey(phrase, fromBase64url(wrapper.salt, 22), wrapper.iterations);
  const plaintext = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: decodedIv,
    additionalData: encoder.encode(canonicalJson({ purpose: "eopd:offline-passphrase:v1", ...vaultIdentity(identity), parameters })), tagLength: 128 }, key, fromBase64url(ciphertext, 64)));
  try {
    if (plaintext.byteLength !== 32) throw new Error("Invalid unwrapped key.");
    return plaintext.slice();
  } finally { plaintext.fill(0); }
}

export async function createInstallationKey() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const exported = await crypto.subtle.exportKey("jwk", pair.publicKey);
  return { publicKey: { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y },
    privateJwk: await crypto.subtle.exportKey("jwk", pair.privateKey) };
}
export const importInstallationKey = (jwk) => crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
export const signOfflineMessage = async (key, message) => base64url(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(canonicalJson(message))));

async function deriveRecoveryKey(privateKey, publicJwk, salt, binding) {
  const publicKey = await crypto.subtle.importKey("jwk", assertPublicP256(publicJwk), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: publicKey }, privateKey, 256);
  try {
    const material = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: encoder.encode(canonicalJson(binding)) }, material,
      { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  } finally { new Uint8Array(shared).fill(0); }
}
export async function sealRecoveryKey(rawKey, publicJwk, kid, binding) {
  if (new Uint8Array(rawKey).byteLength !== 32) throw new Error("Invalid recovery key.");
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const exported = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const salt = randomBytes(32);
  const iv = randomBytes(12);
  const key = await deriveRecoveryKey(pair.privateKey, publicJwk, salt, binding);
  const bytes = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv,
    additionalData: encoder.encode(canonicalJson({ v: 1, kid, binding })), tagLength: 128 }, key, rawKey));
  return { v: 1, kid, epk: { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y }, salt: base64url(salt), iv: base64url(iv),
    ciphertext: base64url(bytes.slice(0, -16)), tag: base64url(bytes.slice(-16)) };
}
export async function openRecoveryKey(envelope, privateKey, binding) {
  if (!envelope || envelope.v !== 1 || Object.keys(envelope).sort().join(",") !== "ciphertext,epk,iv,kid,salt,tag,v") throw new Error("Unsupported recovery envelope.");
  const salt = fromBase64url(envelope.salt, 43);
  const iv = fromBase64url(envelope.iv, 16);
  const ciphertext = fromBase64url(envelope.ciphertext, 43);
  const tag = fromBase64url(envelope.tag, 22);
  if (salt.length !== 32 || iv.length !== 12 || ciphertext.length !== 32 || tag.length !== 16) throw new Error("Invalid recovery envelope.");
  const key = await deriveRecoveryKey(privateKey, envelope.epk, salt, binding);
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv,
    additionalData: encoder.encode(canonicalJson({ v: 1, kid: envelope.kid, binding })), tagLength: 128 }, key, new Uint8Array([...ciphertext, ...tag])));
}
