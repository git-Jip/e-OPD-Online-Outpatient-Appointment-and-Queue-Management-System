import assert from "node:assert/strict";

export async function withForcedAuditFailure(_prisma, action, callback) {
  // Some suites install their isolated gateway settings before importing the
  // application; do not initialize its environment merely by importing a helper.
  const { rawPrisma } = await import("../../../src/config/prisma.js");
  // Intercept the underlying transaction, while application calls continue
  // through the guarded facade. Patching the facade would overwrite this same
  // target with its own wrapper and recurse instead of exercising rollback.
  const originalTransaction = rawPrisma.$transaction;
  let auditAttempted = false;
  rawPrisma.$transaction = function (transactionCallback, options) {
    if (typeof transactionCallback !== "function") return originalTransaction.call(rawPrisma, transactionCallback, options);
    return originalTransaction.call(rawPrisma, async (transaction) => {
      const originalCreate = transaction.auditTrail.create;
      transaction.auditTrail.create = (args) => {
        if (args.data.action === action) {
          auditAttempted = true;
          throw new Error(`Forced ${action} audit failure`);
        }
        return originalCreate.call(transaction.auditTrail, args);
      };
      return transactionCallback(transaction);
    }, options);
  };
  try {
    await callback();
  } finally {
    rawPrisma.$transaction = originalTransaction;
  }
  assert.equal(auditAttempted, true);
}

// Force the automatic restore audit to fail inside the real bill writer's
// transaction. The API must return a failure and keep the draft bill and archive.
export async function assertAuditFailureRollsBackPosting({
  prisma, request, path, headers, input, patientId, paymentId,
}) {
  await withForcedAuditFailure(prisma, "PATIENT_RESTORED", async () => {
    await assert.rejects(
      request(path, {
        method: "POST",
        headers,
        body: JSON.stringify(input),
      }),
      /500:/,
    );
  });
  assert.equal((await prisma.paymentRecord.findUniqueOrThrow({
    where: { id: paymentId },
  })).isPosted, false);
  assert.equal((await prisma.archive.findFirstOrThrow({
    where: { entityType: "PATIENT", entityId: patientId },
  })).restoredAt, null);
}
