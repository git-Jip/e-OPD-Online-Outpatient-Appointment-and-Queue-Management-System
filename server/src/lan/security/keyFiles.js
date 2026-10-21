import { readFile } from "node:fs/promises";
import { createPrivateKey, createPublicKey } from "node:crypto";

async function jsonFile(path) {
  const bytes = await readFile(path);
  if (bytes.length > 65536) throw new Error("Oversized protected key configuration.");
  return JSON.parse(bytes);
}
function validity(value) {
  const notBefore = Date.parse(value.notBefore), notAfter = Date.parse(value.notAfter);
  if (!Number.isFinite(notBefore) || !Number.isFinite(notAfter) || notAfter <= notBefore ||
      typeof value.keyId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(value.keyId)) throw new Error("Invalid key provenance.");
  return { keyId: value.keyId, notBefore, notAfter };
}
export async function readSigner(path) {
  const value = await jsonFile(path), key = { ...validity(value), privateKey: createPrivateKey(value.privateKeyPem) };
  if (key.privateKey.asymmetricKeyType !== "ed25519" || Date.now() < key.notBefore || Date.now() >= key.notAfter) throw new Error("Current Ed25519 signer required.");
  return key;
}
export async function readVerificationKeys(path) {
  const values = await jsonFile(path), keys = new Map();
  if (!Array.isArray(values) || !values.length || values.length > 10) throw new Error("Bounded cloud public-key history required.");
  for (const value of values) {
    const key = { ...validity(value), publicKey: createPublicKey(value.publicKeyPem) };
    if (key.publicKey.asymmetricKeyType !== "ed25519" || keys.has(key.keyId)) throw new Error("Invalid verification key.");
    keys.set(key.keyId, key);
  }
  return keys;
}
export async function readStorageKeys(path) {
  const value = await jsonFile(path), keys = new Map();
  for (const [id, encoded] of Object.entries(value.keys ?? {})) {
    const key = Buffer.from(encoded, "base64");
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id) || key.length !== 32 || key.toString("base64") !== encoded) throw new Error("Dedicated storage key invalid.");
    keys.set(id, key);
  }
  if (!keys.has(value.activeKeyId) || keys.size > 10) throw new Error("Active storage key required.");
  return { activeKeyId: value.activeKeyId, keys };
}
