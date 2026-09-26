-- Correct the original backfill, which used the literal pattern 'D' instead
-- of removing non-digit characters. This update is idempotent and preserves
-- the contact number exactly as entered; only the comparable helper column is
-- repaired.
-- Rollback is intentionally unnecessary: the source contactNumber is unchanged,
-- and both older and newer application versions accept the corrected helper.
UPDATE "PatientProfile"
SET "contactNumberNormalized" = CASE
    WHEN length(regexp_replace("contactNumber", '[^0-9]', '', 'g')) >= 10
      THEN right(regexp_replace("contactNumber", '[^0-9]', '', 'g'), 10)
    ELSE NULL
END
WHERE "contactNumberNormalized" IS DISTINCT FROM CASE
    WHEN length(regexp_replace("contactNumber", '[^0-9]', '', 'g')) >= 10
      THEN right(regexp_replace("contactNumber", '[^0-9]', '', 'g'), 10)
    ELSE NULL
END;
