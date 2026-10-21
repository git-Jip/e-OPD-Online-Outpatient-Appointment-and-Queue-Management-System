BEGIN;
-- A remote revocation can be unknown during a partition. Retain capture within
-- the original signed window; current authorization conflicts are held in REVIEW.
CREATE OR REPLACE FUNCTION "LanReceipt_capture_bounds"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "LanPreparation" p WHERE p.id = NEW."preparationId"
    AND p."preparedAt" <= NEW."capturedAt" AND p."expiresAt" > NEW."capturedAt") THEN
    RAISE EXCEPTION 'LAN receipt capture is outside the preparation bounds';
  END IF;
  RETURN NEW;
END $$;
COMMIT;
