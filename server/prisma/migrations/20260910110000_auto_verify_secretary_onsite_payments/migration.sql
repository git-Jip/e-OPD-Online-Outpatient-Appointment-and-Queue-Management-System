-- Existing fully paid onsite payments recorded by doctor secretaries no longer
-- require the same role to perform a second approval action.
UPDATE "Payment" AS payment
SET
  "status" = 'VERIFIED',
  "verifiedById" = payment."recordedById",
  "verifiedAt" = COALESCE(payment."paidAt", payment."updatedAt", CURRENT_TIMESTAMP),
  "rejectionReason" = NULL
FROM "User" AS recorder
INNER JOIN "Role" AS role ON role."id" = recorder."roleId"
WHERE payment."recordedById" = recorder."id"
  AND role."code" = 'DOCTOR_SECRETARY'
  AND payment."status" = 'PENDING_VERIFICATION'
  AND payment."amountPaid" >= payment."amountDue";
