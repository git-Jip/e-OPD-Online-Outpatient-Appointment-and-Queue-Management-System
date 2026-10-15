import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { AppError } from "../common/utils/AppError.js";

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const TOTP_ISSUER = "e-OPD";
const FACTOR_AAD = "e-opd:mfa:totp:v1\0";
const RECOVERY_DOMAIN = "e-opd:mfa:recovery:v1\0";
const ENVELOPE_VERSION = "v1";

export function readMfaKey(config = process.env) {
  const value = config.MFA_ENCRYPTION_KEY;
  if (
    typeof value !== "string" ||
    !/^[0-9a-fA-F]{64}$/.test(value) ||
    [config.JWT_SECRET, config.BACKUP_ENCRYPTION_KEY].some(
      (other) => typeof other === "string" && value.toLowerCase() === other.toLowerCase(),
    )
  ) {
    throw new AppError("Authenticator security is not configured.", 503);
  }
  return Buffer.from(value, "hex");
}

function requireKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw new TypeError("A 32-byte authenticator key is required.");
  }
}

function encodeBase32(bytes) {
  let bits = 0;
  let buffer = 0;
  let result = "";
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      result += BASE32[(buffer >>> bits) & 31];
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) result += BASE32[(buffer << (5 - bits)) & 31];
  return result;
}

function decodeBase32(value) {
  if (typeof value !== "string" || !/^[A-Z2-7]{32}$/.test(value)) {
    throw new TypeError("Invalid authenticator secret.");
  }
  let bits = 0;
  let buffer = 0;
  const result = [];
  for (const char of value) {
    buffer = (buffer << 5) | BASE32.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      result.push((buffer >>> bits) & 255);
      buffer &= (1 << bits) - 1;
    }
  }
  return Buffer.from(result);
}

export function generateTotpSecret() {
  return encodeBase32(randomBytes(20));
}

export function totpEnrollmentUri(secret, email) {
  decodeBase32(secret);
  if (typeof email !== "string" || !email) {
    throw new TypeError("An account email is required.");
  }
  const label = `${TOTP_ISSUER}:${email}`;
  const query = new URLSearchParams({
    secret,
    issuer: TOTP_ISSUER,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${query}`;
}

export function totpAtStep(secret, step, digits = 6) {
  if (!Number.isSafeInteger(step) || step < 0 || ![6, 8].includes(digits)) {
    throw new RangeError("Invalid authenticator time step.");
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", decodeBase32(secret)).update(counter).digest();
  const offset = digest.at(-1) & 15;
  const truncated = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(truncated % 10 ** digits).padStart(digits, "0");
}

export function acceptedTotpStep(secret, code, {
  nowMs = Date.now(),
  lastAcceptedStep = null,
} = {}) {
  if (typeof code !== "string" || !/^[0-9]{6}$/.test(code)) return null;
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) {
    throw new RangeError("Invalid authenticator time.");
  }
  const currentStep = Math.floor(nowMs / 30_000);
  const lastStep = lastAcceptedStep === null ? -1 : Number(lastAcceptedStep);
  if (!Number.isSafeInteger(lastStep) || lastStep < -1) {
    throw new RangeError("Invalid previous authenticator time step.");
  }
  let accepted = null;
  for (let step = Math.max(0, currentStep - 1); step <= currentStep + 1; step += 1) {
    const expected = Buffer.from(totpAtStep(secret, step));
    if (timingSafeEqual(expected, Buffer.from(code)) && step > lastStep) {
      accepted = step;
    }
  }
  return accepted;
}

function requireUserId(userId) {
  if (typeof userId !== "string" || !/^[0-9a-fA-F-]{36}$/.test(userId)) {
    throw new TypeError("A user identifier is required.");
  }
}

export function encryptTotpSecret(secret, userId, key) {
  decodeBase32(secret);
  requireUserId(userId);
  requireKey(key);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(`${FACTOR_AAD}${userId}`));
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [ENVELOPE_VERSION, iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(":");
}

export function decryptTotpSecret(envelope, userId, key) {
  requireUserId(userId);
  requireKey(key);
  const parts = typeof envelope === "string" ? envelope.split(":") : [];
  if (parts.length !== 4 || parts[0] !== ENVELOPE_VERSION ||
      parts.slice(1).some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) {
    throw new AppError("Authenticator data is unavailable.", 503);
  }
  try {
    const [, ivText, tagText, encryptedText] = parts;
    const iv = Buffer.from(ivText, "base64url");
    const tag = Buffer.from(tagText, "base64url");
    if (iv.length !== 12 || tag.length !== 16) throw new Error("Invalid envelope");
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(`${FACTOR_AAD}${userId}`));
    decipher.setAuthTag(tag);
    const secret = Buffer.concat([
      decipher.update(Buffer.from(encryptedText, "base64url")),
      decipher.final(),
    ]).toString("utf8");
    decodeBase32(secret);
    return secret;
  } catch {
    throw new AppError("Authenticator data is unavailable.", 503);
  }
}

export function generateRecoveryCodes(count = 10) {
  if (!Number.isInteger(count) || count < 1 || count > 20) {
    throw new RangeError("Invalid recovery-code count.");
  }
  return Array.from({ length: count }, () => {
    const code = encodeBase32(randomBytes(10));
    return code.match(/.{4}/g).join("-");
  });
}

export function normalizeRecoveryCode(input) {
  if (typeof input !== "string" || !/^[A-Za-z2-7 -]+$/.test(input)) return null;
  const code = input.toUpperCase().replace(/[ -]/g, "");
  return /^[A-Z2-7]{16}$/.test(code) ? code : null;
}

export function hashRecoveryCode(code, userId, key) {
  const normalized = normalizeRecoveryCode(code);
  requireUserId(userId);
  requireKey(key);
  if (!normalized) throw new TypeError("Invalid recovery code.");
  return createHmac("sha256", key)
    .update(RECOVERY_DOMAIN)
    .update(userId)
    .update("\0")
    .update(normalized)
    .digest("hex");
}
