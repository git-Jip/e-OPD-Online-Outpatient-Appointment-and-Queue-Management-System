import {
  hashRecoveryCode,
  normalizeRecoveryCode,
} from "./applicationMfaCrypto.js";

// The conditional update is the single-use boundary. Concurrent submissions
// cannot both change an unused row to used.
export async function consumeRecoveryCode(recoveryCodeStore, {
  code,
  userId,
  key,
  now = new Date(),
}) {
  const normalized = normalizeRecoveryCode(code);
  if (!normalized) return false;
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new TypeError("Invalid recovery-code time.");
  }
  const result = await recoveryCodeStore.updateMany({
    where: {
      userId,
      codeHash: hashRecoveryCode(normalized, userId, key),
      usedAt: null,
    },
    data: { usedAt: now },
  });
  return result.count === 1;
}
