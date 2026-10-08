import { createHmac, randomInt } from "node:crypto";
import { AppError } from "../common/utils/AppError.js";

export const PAIRING_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const HASH_DOMAIN = "eopd:patient-account-pairing:v1\0";

export function pairingSecretKey(secretHex) {
  if (typeof secretHex !== "string" || !/^[0-9a-fA-F]{64}$/.test(secretHex)) {
    throw new AppError("Account pairing is temporarily unavailable.", 503);
  }
  return Buffer.from(secretHex, "hex");
}

export function generatePairingCode(pickIndex = () => randomInt(PAIRING_ALPHABET.length)) {
  let plain = "";
  for (let index = 0; index < 12; index += 1) {
    const value = pickIndex();
    if (!Number.isInteger(value) || value < 0 || value >= PAIRING_ALPHABET.length) {
      throw new RangeError("Pairing code generator returned an invalid index.");
    }
    plain += PAIRING_ALPHABET[value];
  }
  return `${plain.slice(0, 4)}-${plain.slice(4, 8)}-${plain.slice(8)}`;
}

export function normalizePairingCode(input) {
  if (typeof input !== "string" || !/^[0-9A-Za-z -]+$/.test(input)) {
    return null;
  }
  const plain = input.toUpperCase().replace(/[ -]/g, "");
  return plain.length === 12 && [...plain].every((char) => PAIRING_ALPHABET.includes(char))
    ? plain
    : null;
}

export function hashPairingCode(normalizedCode, secretKey) {
  return createHmac("sha256", secretKey)
    .update(HASH_DOMAIN)
    .update(normalizedCode)
    .digest("hex");
}

export function pairingStatus(pairing, now = new Date()) {
  if (pairing.consumedAt) return "CONSUMED";
  if (pairing.cancelledAt) return "CANCELLED";
  if (pairing.expiresAt <= now) return "EXPIRED";
  return pairing.boundAt ? "BOUND" : "ISSUED";
}
