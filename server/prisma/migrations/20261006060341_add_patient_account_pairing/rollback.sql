-- Run only after the application has reverted to code that never reads/writes
-- PatientAccountPairing and its bound/consumed provenance has been preserved.
-- This destructive step requires separate operational authorization.
DROP TABLE IF EXISTS "PatientAccountPairing";
