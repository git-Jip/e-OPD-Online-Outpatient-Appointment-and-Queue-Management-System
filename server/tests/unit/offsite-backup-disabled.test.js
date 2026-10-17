import assert from "node:assert/strict";
import test from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://example:example@127.0.0.1:5432/eopd_test";
process.env.JWT_SECRET = "unit-test-secret-with-at-least-32-characters";
process.env.EOPD_OFFSITE_BACKUP_RELEASE = "disabled";

const { latestOffsiteBackupStatus, createOffsiteSnapshot } = await import(
  "../../src/services/offsiteBackupService.js"
);
const { startOffsiteBackupScheduler } = await import(
  "../../src/services/offsiteBackupScheduler.js"
);

test("disabled offsite backup does not touch storage or the database", async () => {
  assert.deepEqual(await latestOffsiteBackupStatus(), {
    enabled: false,
    completedAt: null,
    healthy: false,
  });
  assert.equal(typeof startOffsiteBackupScheduler(), "function");
  await assert.rejects(createOffsiteSnapshot(), /Offsite backup is disabled/);
});
