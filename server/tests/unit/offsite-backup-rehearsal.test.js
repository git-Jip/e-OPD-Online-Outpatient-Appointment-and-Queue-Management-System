import assert from "node:assert/strict";
import test from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://example:example@127.0.0.1:5432/eopd_test";
process.env.JWT_SECRET = "unit-test-secret-with-at-least-32-characters";

const { validateLocalRehearsalUrl, validateRecoveredMedicalReferences } = await import(
  "../../src/services/offsiteBackupRehearsal.js"
);
const { estimateSnapshotBytes } = await import(
  "../../src/services/offsiteBackupService.js"
);

test("restore rehearsal accepts only a local maintenance database", () => {
  assert.equal(
    validateLocalRehearsalUrl("postgresql://test:test@127.0.0.1:5432/postgres").hostname,
    "127.0.0.1",
  );
  assert.throws(
    () => validateLocalRehearsalUrl("postgresql://test:test@db.example.com:5432/postgres"),
    /local PostgreSQL/,
  );
  assert.throws(
    () => validateLocalRehearsalUrl("postgresql://test:test@localhost:5432/postgres?host=remote.example.com"),
    /local PostgreSQL/,
  );
  assert.throws(
    () => validateLocalRehearsalUrl("postgresql://test:test@localhost:5432/"),
    /local PostgreSQL/,
  );
});

test("recovery mapping covers every restored medical document reference", () => {
  const manifest = {
    medicalBucket: "e-opd-medical-requests",
    medicalFiles: [{ objectPath: "request/one.pdf" }],
  };
  assert.equal(
    validateRecoveredMedicalReferences(
      manifest,
      ["supabase://e-opd-medical-requests/request/one.pdf"],
    ),
    1,
  );
  assert.throws(
    () => validateRecoveredMedicalReferences(
      manifest,
      ["supabase://e-opd-medical-requests/request/missing.pdf"],
    ),
    /missing from the backup/,
  );
});

test("capacity estimate includes every medical file and rejects unknown sizes", () => {
  const estimated = estimateSnapshotBytes(10_000, [
    { recorded_size: "100" },
    { recorded_size: "200" },
  ]);
  assert.ok(estimated > 10_300);
  assert.throws(
    () => estimateSnapshotBytes(10_000, [{ recorded_size: null }]),
    /size is unavailable/,
  );
});

test("recovery rejects a missing retained certificate even when the current document exists", () => {
  const manifest = {
    medicalBucket: "e-opd-medical-requests",
    medicalFiles: [{ objectPath: "request/current.pdf" }],
  };
  const references = [
    "supabase://e-opd-medical-requests/request/current.pdf",
    "supabase://e-opd-medical-requests/request/previous-certificate.pdf",
  ];
  assert.throws(() => validateRecoveredMedicalReferences(manifest, references), /missing from the backup/);
  manifest.medicalFiles.push({ objectPath: "request/previous-certificate.pdf" });
  assert.equal(validateRecoveredMedicalReferences(manifest, references), 2);
});
