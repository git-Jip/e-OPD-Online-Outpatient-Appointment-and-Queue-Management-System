import { canonical, decryptStorage } from "../security/envelopes.js";
import { snapshotAad } from "../preparation/bindings.js";
import { digest, identifier } from "./manifest.js";

// Check every typed encrypted clinical record, including keys rotated before
// the first retained operation. Restoring matching ciphertext alone is insufficient.
export async function verifyRecoveryStorage(client, storage, schema = "public") {
  const plans = [
    { table: "LocalOperation", column: "encryptedPayload", aad: row => `LOCAL_OPERATION:${row.id}`, hash: "payloadHash" },
    { table: "LocalPreparedSnapshot", column: "encryptedPayload", aad: row => snapshotAad(row.manifest.payload), hash: "dataHash" },
    { table: "LocalClinicVisit", column: "encryptedDetails", aad: row => `LOCAL_VISIT:${row.scopeId}:${row.epoch}:${row.id}` },
    { table: "LocalDiagnosisRevision", column: "encryptedContent", aad: row => `LOCAL_DIAGNOSIS:${row.id}` },
    { table: "LocalRegistrationDraftRevision", column: "encryptedPatient", aad: row => `LOCAL_REGISTRATION_DRAFT:${row.id}` },
    { table: "LocalBillRevision", column: "encryptedSnapshot", aad: row => `LOCAL_BILL:${row.billId}:${row.scopeId}:${row.epoch}:${row.version}` },
  ];
  for (const plan of plans) {
    const rows = (await client.query(`SELECT * FROM ${identifier(schema)}.${identifier(plan.table)} WHERE ${identifier(plan.column)} IS NOT NULL`)).rows;
    for (const row of rows) {
      const bytes = decryptStorage(row[plan.column], Buffer.from(storage.keys[row.keyId], "base64"), plan.aad(row));
      if (plan.hash && digest(canonical(JSON.parse(bytes))) !== row[plan.hash]) throw new Error("Retained encrypted evidence or recovery key verification failed.");
      JSON.parse(bytes);
    }
  }
}
