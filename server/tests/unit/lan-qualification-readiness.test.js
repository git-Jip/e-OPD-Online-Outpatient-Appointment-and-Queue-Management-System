import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { assessPilotReadiness, qualificationReportsHash } from "../../src/lan/qualification/readiness.js";
import { isolatedTestEnvironment } from "../../src/lan/qualification/runner.js";
import { signEnvelope } from "../../src/lan/security/envelopes.js";

test("qualification isolates the DB and external integrations without copying runtime credentials", () => {
  const result = isolatedTestEnvironment("postgresql://fixture@127.0.0.1/eopd_lan_test_owned", { PATH: "tools", CLERK_SECRET_KEY: "must-not-copy", PAYMONGO_SECRET_KEY: "must-not-copy", SMTP_PASS: "must-not-copy", DATABASE_URL: "cloud-secret", LAN_RUNTIME: "foundation" });
  assert.equal(result.DATABASE_URL, result.LAN_TEST_ADMIN_URL); assert.equal(result.NODE_ENV, "test");
  for (const key of ["CLERK_SECRET_KEY", "PAYMONGO_SECRET_KEY", "SMTP_PASS", "LAN_RUNTIME"]) assert.equal(Object.hasOwn(result, key), false);
  assert.equal(result.VITE_CLERK_PUBLISHABLE_KEY, ""); assert.equal(result.EOPD_TEST_CLERK_CONFIGURED, "false");
});
test("test-only green reports cannot authorize a pilot; exact hardware signature, version and targets are required", () => {
  const at = Date.now(), fingerprint = "a".repeat(64), signer = { ...generateKeyPairSync("ed25519"), keyId: "independent-reviewer", notBefore: at - 1000, notAfter: at + 43200000 };
  const groups = { lan: ["unit", "lan-failure-matrix", "strict-tls", "lint", "cloud-schema", "local-schema", "migration-parity"], regression: ["ordinary-regression"], browser: ["build", "lan-browser", "ordinary-browser", "pwa"] };
  const reports = Object.entries(groups).map(([suite, ids]) => ({ formatVersion: 1, suite, source: { fingerprint }, finishedSource: { fingerprint }, sourceUnchanged: true, automatedPassed: true,
    database: { disposable: true, removed: true }, results: ids.map(id => ({ id, state: "PASSED", exitCode: 0 })) }));
  const evidence = { kind: "LAN_PILOT_QUALIFICATION", audience: "eopd-lan-pilot", sourceFingerprint: fingerprint, reportsHash: qualificationReportsHash(reports), issuedAt: at, expiresAt: at + 60000,
    machineReference: "Synthetic qualification machine", configurationHash: "b".repeat(64), reviewer: "Synthetic independent reviewer", independentReviewPassed: true,
    owners: { clinical: "Synthetic clinician", cash: "Synthetic cashier", support: "Synthetic support", rollback: "Synthetic rollback" },
    measured: { physicalDevices: 10, doctorDayScopes: 5, selectedPatients: 1000, visits: 500, durableSaveP95Ms: 2000, durableSaveP99Ms: 5000, quietFailoverMs: 15000, journalRecoveryMs: 60000, isolatedRestoreMs: 1800000, backupIntervalMs: 60000 },
    checks: Object.fromEntries(["trustedDnsTls", "certificateRenewal", "firewallAndRouter", "serviceRestart", "upsAndPowerLoss", "disconnectedBrowserReopen", "cashEndOfDay", "independentDurableBackup", "recoveryKeyCustody", "replacementMachineRestore", "cloudEpochVerified", "noSecondOwner", "manualFallback", "rollbackPreservesFence", "legacyEvidencePreserved", "privacyInspection", "restrictedRuntimeRoles"].map(k => [k, true])) };
  const assess = overrides => assessPilotReadiness({ reports, fingerprint, now: at, expectedMachineReference: evidence.machineReference, expectedConfigurationHash: evidence.configurationHash,
    trustedKeys: new Map([[signer.keyId, signer]]), attestation: signEnvelope(evidence, signer), ...overrides });
  assert.equal(assess({ attestation: null }).readyForPilotApproval, false);
  assert.equal(assess({ trustedKeys: new Map() }).readyForPilotApproval, false);
  assert.equal(assess({ fingerprint: "c".repeat(64) }).readyForPilotApproval, false);
  assert.equal(assess({ now: at + 60000 }).readyForPilotApproval, false);
  assert.equal(assess({ attestation: signEnvelope({ ...evidence, measured: { ...evidence.measured, durableSaveP99Ms: 5001 } }, signer) }).readyForPilotApproval, false);
  assert.equal(assess({ expectedMachineReference: "Different machine" }).readyForPilotApproval, false);
  const altered = structuredClone(reports); altered[0].results[0].durationMs = 1;
  assert.equal(assess({ reports: altered }).readyForPilotApproval, false);
  assert.deepEqual(assess(), { readyForPilotApproval: true, productionEnabled: false, pilotAuthorized: false, missing: [], machineReference: evidence.machineReference, configurationHash: evidence.configurationHash });
});
