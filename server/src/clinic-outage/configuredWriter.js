import { readSigner, readStorageKeys } from "../lan/security/keyFiles.js";
import { createSnapshotProvider } from "./snapshotProvider.js";
import { createCloudWriterRuntime } from "./writerRuntime.js";
import { pausedClinic } from "./authority.js";
import { createGatewayEvidence } from "./gatewayEvidence.js";

export async function configuredCloudWriter(database) {
  if (process.env.CLINIC_OUTAGE_WRITERS !== "enabled") throw pausedClinic("Prepared clinic writes require the configured ownership controller.");
  try {
    const signer = await readSigner(process.env.CLINIC_OUTAGE_SIGNER_PATH), storage = await readStorageKeys(process.env.CLINIC_OUTAGE_STORAGE_KEYS_PATH);
    return { ...createCloudWriterRuntime({ database, signer, buildSnapshot: createSnapshotProvider({ signer, storage }) }),
      evidence: createGatewayEvidence({ database, storage }) };
  } catch { throw pausedClinic("The clinic ownership controller is unavailable."); }
}
