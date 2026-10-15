BEGIN;

LOCK TABLE "UserMfaAttempt" IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "UserMfaAttempt" LIMIT 1) THEN
    RAISE EXCEPTION 'Refusing to drop nonempty UserMfaAttempt security state';
  END IF;
END $$;

DROP TABLE "UserMfaAttempt";

COMMIT;
