-- Verified record ownership is managed by the server, never by browser roles.
ALTER TABLE "PatientRecordAccess" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "PatientRecordAccess" FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "PatientRecordAccess" FROM anon;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "PatientRecordAccess" FROM authenticated;
  END IF;
END $$;
