const DEFAULT_MAX_RETRIES = 2;

export function isSerializationConflict(error) {
  return (
    error?.code === "P2034" ||
    ["40001", "40P01"].includes(error?.cause?.originalCode) ||
    (error?.code === "P2010" &&
      ["40001", "40P01"].includes(
        error.meta?.driverAdapterError?.cause?.originalCode,
      ))
  );
}

/**
 * Runs a database operation at serializable isolation and retries conflicts
 * that are safe to replay from a fresh snapshot.
 */
export async function runSerializableTransaction(
  database,
  operation,
  {
    retryCodes = ["P2034"],
    maxRetries = DEFAULT_MAX_RETRIES,
    retryDelayMs = 0,
    transactionOptions = {},
  } = {},
) {
  const retryableCodes = new Set(retryCodes);

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await database.$transaction(operation, {
        ...transactionOptions,
        isolationLevel: "Serializable",
      });
    } catch (error) {
      if (
        (!retryableCodes.has(error.code) &&
          !(retryableCodes.has("P2034") && isSerializationConflict(error))) ||
        attempt >= maxRetries
      ) {
        throw error;
      }
      if (retryDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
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
