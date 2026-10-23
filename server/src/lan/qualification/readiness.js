import { z } from "zod";
import { canonical, hash, verifyEnvelope } from "../security/envelopes.js";

const required = { lan: ["unit", "lan-failure-matrix", "strict-tls", "lint", "cloud-schema", "local-schema", "migration-parity"],
  regression: ["ordinary-regression"], browser: ["build", "lan-browser", "ordinary-browser", "pwa"] };
const hardware = z.object({
  protocolVersion: z.literal(1), keyId: z.string(), kind: z.literal("LAN_PILOT_QUALIFICATION"), audience: z.literal("eopd-lan-pilot"),
  issuedAt: z.number().int(), expiresAt: z.number().int(), sourceFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  reportsHash: z.string().regex(/^[a-f0-9]{64}$/),
  machineReference: z.string().trim().min(3).max(150), configurationHash: z.string().regex(/^[a-f0-9]{64}$/),
  reviewer: z.string().trim().min(3).max(150), independentReviewPassed: z.literal(true),
  owners: z.object({ clinical: z.string().trim().min(3), cash: z.string().trim().min(3), support: z.string().trim().min(3), rollback: z.string().trim().min(3) }).strict(),
  measured: z.object({ physicalDevices: z.number().int().min(10), doctorDayScopes: z.number().int().min(5), selectedPatients: z.number().int().min(1000), visits: z.number().int().min(500),
    durableSaveP95Ms: z.number().int().positive().max(2000), durableSaveP99Ms: z.number().int().positive().max(5000),
    quietFailoverMs: z.number().int().positive().max(15000), journalRecoveryMs: z.number().int().positive().max(60000),
    isolatedRestoreMs: z.number().int().positive().max(1800000), backupIntervalMs: z.number().int().positive().max(60000) }).strict(),
  checks: z.object({ trustedDnsTls: z.literal(true), certificateRenewal: z.literal(true), firewallAndRouter: z.literal(true),
    serviceRestart: z.literal(true), upsAndPowerLoss: z.literal(true), disconnectedBrowserReopen: z.literal(true),
    cashEndOfDay: z.literal(true), independentDurableBackup: z.literal(true), recoveryKeyCustody: z.literal(true),
    replacementMachineRestore: z.literal(true), cloudEpochVerified: z.literal(true), noSecondOwner: z.literal(true),
    manualFallback: z.literal(true), rollbackPreservesFence: z.literal(true), legacyEvidencePreserved: z.literal(true),
    privacyInspection: z.literal(true), restrictedRuntimeRoles: z.literal(true) }).strict(),
}).strict();

// This gate reports eligibility for separate pilot approval. It never changes
// an environment flag, grants authority, or treats software tests as hardware proof.
export const qualificationReportsHash = reports => hash(canonical([...reports].sort((a, b) => a.suite.localeCompare(b.suite))));
export function assessPilotReadiness({ reports = [], attestation, trustedKeys = new Map(), fingerprint, expectedMachineReference, expectedConfigurationHash, now = Date.now() }) {
  const missing = [];
  for (const [suite, ids] of Object.entries(required)) {
    const report = reports.find(r => r.suite === suite);
    if (!report || report.formatVersion !== 1 || report.source?.fingerprint !== fingerprint || report.finishedSource?.fingerprint !== fingerprint ||
      !report.sourceUnchanged || !report.automatedPassed || report.database?.disposable !== true || report.database?.removed !== true || !Array.isArray(report.results)) {
      missing.push(`automated:${suite}`); continue;
    }
    for (const id of ids) if (!report.results.some(r => r.id === id && r.state === "PASSED" && r.exitCode === 0)) missing.push(`automated:${id}`);
  }
  try {
    if (!expectedMachineReference || !/^[a-f0-9]{64}$/.test(expectedConfigurationHash ?? "")) throw new Error("Explicit intended deployment required.");
    const evidence = hardware.parse(verifyEnvelope(attestation, trustedKeys, { kind: "LAN_PILOT_QUALIFICATION", audience: "eopd-lan-pilot", sourceFingerprint: fingerprint,
      reportsHash: qualificationReportsHash(reports), machineReference: expectedMachineReference, configurationHash: expectedConfigurationHash }, now));
    if (evidence.measured.durableSaveP99Ms < evidence.measured.durableSaveP95Ms) missing.push("hardware:invalid-percentiles");
  } catch { missing.push("hardware:current-trusted-attestation"); }
  return { readyForPilotApproval: !missing.length, productionEnabled: false, pilotAuthorized: false, missing,
    ...(!missing.length ? { machineReference: expectedMachineReference, configurationHash: expectedConfigurationHash } : {}) };
}
