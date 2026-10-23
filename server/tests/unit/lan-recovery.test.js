import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { recoveryDatabaseUrl } from "../../src/lan/recovery/postgres.js";
import { validateRecoveryKey, validateStorageKeys, validateManifest, recoveryContract, sourceDigest } from "../../src/lan/recovery/manifest.js";

test("recovery target and key contracts reject clinic databases, overrides and weak or missing keys", () => {
  for (const url of ["postgresql://u:p@cloud.test/eopd_lan_test_" + "a".repeat(32), "postgresql://u:p@localhost/eopd_lan",
    "postgresql://u:p@localhost/eopd_lan_test_a", "postgresql://u:p@localhost/eopd_lan_test_" + "a".repeat(32) + "?host=cloud"]) {
    assert.throws(() => recoveryDatabaseUrl(url));
  }
  assert.match(recoveryDatabaseUrl("postgresql://u:p@localhost/eopd_lan_test_" + "a".repeat(32)), /127\.0\.0\.1/);
  for (const key of [undefined, "password", "a".repeat(42)]) assert.throws(() => validateRecoveryKey(key));
  assert.equal(typeof validateRecoveryKey(randomBytes(32).toString("base64url")), "string");
  assert.throws(() => validateStorageKeys({ activeKeyId: "k", keys: { k: randomBytes(32).toString("base64") } }, ["missing"]));
});

test("recovery manifest refuses an incompatible protocol, schema or appliance identity", async () => {
  assert.equal(sourceDigest("table\r\nconstraint\r\n"), sourceDigest("table\nconstraint\n"));
  assert.notEqual(sourceDigest("constraint\n"), sourceDigest("changed constraint\n"));
  const serverId = randomUUID(), manifest = { format: "EOPD_LAN_RECOVERY", version: 1, serverId,
    contract: await recoveryContract(), scopes: [{ serverId, protocolVersion: 1, snapshotVersion: 1 }], dumpHash: "a".repeat(64), catalogHash: "b".repeat(64) };
  await validateManifest(manifest, serverId);
  await assert.rejects(validateManifest({ ...manifest, version: 2 }, serverId));
  await assert.rejects(validateManifest({ ...manifest, contract: { ...manifest.contract, schemaHash: "b".repeat(64) } }, serverId));
  await assert.rejects(validateManifest(manifest, randomUUID()));
});

test("backup command requires explicit local configuration and never prints credentials", () => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("LAN_")));
  const cloudCredential = "postgresql://private-user:secret-password@private-cloud.invalid/clinic";
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("../../scripts/lan-recovery.js", import.meta.url))],
    { env: { ...env, DATABASE_URL: cloudCredential }, encoding: "utf8", windowsHide: true });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^LAN_BACKUP_FAILED:/);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr.includes(cloudCredential), false);
  assert.equal(result.stderr.includes("secret-password"), false);
});
