const DEFAULT_MAX_RETRIES = 2;

/**
 * Runs a database operation at serializable isolation and retries conflicts
 * that are safe to replay from a fresh snapshot.
 */
export async function runSerializableTransaction(
  database,
  operation,
  { retryCodes = ["P2034"], maxRetries = DEFAULT_MAX_RETRIES } = {},
) {
  const retryableCodes = new Set(retryCodes);

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await database.$transaction(operation, {
        isolationLevel: "Serializable",
      });
    } catch (error) {
      if (!retryableCodes.has(error.code) || attempt >= maxRetries) {
        throw error;
      }
    }
  }
}

/**
 * Serializes workflows that can create either a Patient row or a record claim
 * for the same account. The database cannot express that cross-table invariant
 * as a unique constraint, so both workflows take the same User row lock before
 * checking either table.
 */
export async function lockUserForUpdate(transaction, userId) {
  await transaction.$queryRaw`
    SELECT "id"
    FROM "User"
    WHERE "id" = ${userId}::uuid
    FOR UPDATE
  `;
}
