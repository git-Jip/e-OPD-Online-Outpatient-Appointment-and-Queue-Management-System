import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { requestAuditContext, writeAuditTrail } from "../services/auditService.js";

const MAX_ATTEMPTS = 8;

// A single PostgreSQL upsert serializes attempts for the same account across
// API instances. Count every mutating MFA request, including successful ones.
export async function reserveApplicationMfaAttempt(userId, database = prisma, onBlocked) {
  const rows = await database.$queryRaw`
    INSERT INTO "UserMfaAttempt" ("userId", "windowStartedAt", "attemptCount", "updatedAt")
    VALUES (${userId}::uuid, CURRENT_TIMESTAMP, 1, CURRENT_TIMESTAMP)
    ON CONFLICT ("userId") DO UPDATE SET
      "attemptCount" = CASE
        WHEN "UserMfaAttempt"."windowStartedAt" <= CURRENT_TIMESTAMP - INTERVAL '15 minutes'
          THEN 1
        ELSE LEAST("UserMfaAttempt"."attemptCount" + 1, 1000000000)
      END,
      "windowStartedAt" = CASE
        WHEN "UserMfaAttempt"."windowStartedAt" <= CURRENT_TIMESTAMP - INTERVAL '15 minutes'
          THEN CURRENT_TIMESTAMP
        ELSE "UserMfaAttempt"."windowStartedAt"
      END,
      "updatedAt" = CURRENT_TIMESTAMP
    RETURNING "attemptCount"
  `;
  if (rows?.length !== 1 || !Number.isInteger(rows[0].attemptCount)) {
    throw new AppError("Authenticator verification is unavailable.", 503);
  }
  if (rows[0].attemptCount > MAX_ATTEMPTS) {
    // Preserve the first rejection and periodic evidence without writing one
    // audit row per hostile retry.
    if (rows[0].attemptCount === MAX_ATTEMPTS + 1 ||
        rows[0].attemptCount % 100 === 0) {
      await onBlocked?.(rows[0].attemptCount);
    }
    throw new AppError("Too many authenticator attempts. Try again later.", 429, {
      code: "MFA_ATTEMPT_LIMIT",
    });
  }
}

export async function limitApplicationMfaAttempts(req, _res, next) {
  await reserveApplicationMfaAttempt(req.auth.userId, prisma, async (attemptCount) => {
    await writeAuditTrail({
      ...requestAuditContext(req),
      action: "MFA_ATTEMPT_BLOCKED",
      outcome: "DENIED",
      entityType: "USER_MFA",
      entityId: req.auth.userId,
      newValues: { attemptCount },
    });
  });
  next();
}
