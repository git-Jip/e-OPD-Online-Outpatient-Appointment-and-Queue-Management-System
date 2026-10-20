import assert from "node:assert/strict";
import test from "node:test";
import { parse } from "dotenv";
import { buildLocalOfflineConfiguration } from "../../scripts/enable-local-offline-clinic.js";
import { readOfflineKeys } from "../../src/config/offlineKeys.js";

const local = "NODE_ENV=development\nDATABASE_URL=postgresql://test:test@localhost:5433/e_opd\n";

test("local setup creates separate persistent keys and is idempotent", () => {
  const configured = buildLocalOfflineConfiguration(local, {});
  const repeated = buildLocalOfflineConfiguration(configured, {});
  assert.equal(repeated, configured);
  const parsed = parse(configured);
  assert.equal(parsed.EOPD_OFFLINE_CLINIC_RELEASE, "enabled");
  const keys = readOfflineKeys(parsed);
  assert.notDeepEqual(keys.signing.keys[keys.signing.activeKid].jwk,
    keys.recovery.keys[keys.recovery.activeKid].jwk);
});

test("local setup refuses production, remote databases and process overrides", () => {
  assert.throws(() => buildLocalOfflineConfiguration(local.replace("development", "production"), {}), /development or test/);
  assert.throws(() => buildLocalOfflineConfiguration(local, { NODE_ENV: "production" }), /development or test/);
  assert.throws(() => buildLocalOfflineConfiguration(local.replace("localhost", "example.com"), {}), /local database/);
  assert.throws(() => buildLocalOfflineConfiguration(local, { DATABASE_URL: "postgresql://test:test@example.com/e_opd" }), /override/);
  assert.throws(() => buildLocalOfflineConfiguration(local, { EOPD_OFFLINE_CLINIC_RELEASE: "disabled" }), /override/);
});

test("local setup refuses duplicate or malformed existing key configuration", () => {
  assert.throws(() => buildLocalOfflineConfiguration(`${local}NODE_ENV=development\n`, {}), /duplicate/);
  assert.throws(() => buildLocalOfflineConfiguration(`${local}OFFLINE_GRANT_KEYS='not-json'\n`, {}), /invalid/);
});
