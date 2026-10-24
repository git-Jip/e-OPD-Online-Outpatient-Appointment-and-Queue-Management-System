import { AppError } from "../common/utils/AppError.js";

// Evidence tables are retained, not restored as a runnable outage subsystem.
export const retainedOperationalTables = Object.freeze([
  "OfflineDevice", "OfflineVaultRecoveryEnvelope", "OfflineAccessGrant",
  "OfflineQueueClaim", "OfflineAuthorityChallenge", "OfflineGrantActivation",
  "OfflineActionReceipt", "OfflineApplicationWork", "OfflinePatientRegistrationDraft",
  "OfflineConsultationHistory", "OfflineHistoryDiagnosisNote", "OfflineDiagnosisDraft",
  "OfflineBillDraft", "OfflineCashCapture",
  "LanServer", "LanClinicScope", "LanPreparation", "LanCloudCheckpoint",
  "LanOperationReceipt", "LanEpochSeal", "LanHandover", "LanApplicationWork",
  "LanReviewOutcome", "LanApplicationMapping", "LanReconciliationWrite",
  "LanCashSettlement", "LanPreparationAccess", "LanPreparedSnapshot", "LanScopeFence",
  "LanWriteIntent", "LanFenceDeployment", "LanGatewayEvidence",
  "LanGatewayApplication", "LanProviderResolution",
]);

export function assertOnlineOnlyBackupArchive(listing) {
  const entries = String(listing).split(/\r?\n/)
    .filter(line => /^\d+;\s/.test(line)).map(line => line.replaceAll('"', ""));
  const archives = entries.flatMap(line => {
    const match = line.match(/;\s+\d+\s+\d+\s+TABLE\s+public\s+((?:Offline|Lan)\w+)\s/);
    return match ? [match[1]] : [];
  });
  const hasFunction = entries.some(line =>
    /;\s+\d+\s+\d+\s+FUNCTION\s+public\s+OperationalOfflineArchive_reject\(\)\s/.test(line));
  const sealed = new Set(entries.flatMap(line => {
    const match = line.match(/;\s+\d+\s+\d+\s+TRIGGER\s+public\s+(\w+)\s+OperationalOfflineArchive_readonly\s/);
    return match ? [match[1]] : [];
  }));
  if (!hasFunction || archives.length !== retainedOperationalTables.length ||
      archives.some(table => !retainedOperationalTables.includes(table)) ||
      retainedOperationalTables.some(table => !sealed.has(table) || !archives.includes(table))) {
    throw new AppError(
      "This backup is not compatible with the online-only system. Recover it in an isolated database, resolve retained offline work, and apply retirement before creating a compatible backup. The original backup has not been changed.",
      409,
    );
  }
}
