-- Manual local rollback only. Refuse to drop an enrolled user's factor or proof.
BEGIN;
LOCK TABLE "UserMfaFactor", "UserMfaRecoveryCode", "UserMfaSession"
  IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "UserMfaFactor")
    OR EXISTS (SELECT 1 FROM "UserMfaRecoveryCode")
    OR EXISTS (SELECT 1 FROM "UserMfaSession") THEN
    RAISE EXCEPTION 'Application MFA tables contain data; back up and plan a separate rollback';
  END IF;
END $$;
DROP TABLE "UserMfaSession";
DROP TABLE "UserMfaRecoveryCode";
DROP TABLE "UserMfaFactor";
COMMIT;
