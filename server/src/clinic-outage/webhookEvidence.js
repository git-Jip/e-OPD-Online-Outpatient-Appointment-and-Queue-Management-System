import { createGatewayEvidence, minimalGatewayFinancial } from "./gatewayEvidence.js";
import { readStorageKeys } from "../lan/security/keyFiles.js";
import { hash, canonical } from "../lan/security/envelopes.js";
import { resolveWriterScopes } from "./writerSelectors.js";

export async function stageClinicWebhook(database, event, rawText, paymentId) {
  const [schema] = await database.$queryRaw`SELECT to_regclass('public."LanScopeFence"') IS NOT NULL AS installed`;
  if (!schema.installed || !await database.lanScopeFence.count()) return null;
  // Flags never suppress provider evidence for an already protected clinic.
  const store = createGatewayEvidence({ database, storage: await readStorageKeys(process.env.CLINIC_OUTAGE_STORAGE_KEYS_PATH) });
  const prior = await database.lanGatewayEvidence.findFirst({ where: { sourceKind: "WEBHOOK", sourceId: hash(canonical(["WEBHOOK", event.eventId])) }, orderBy: { createdAt: "asc" } });
  const row = await store.stage({ sourceKind: "WEBHOOK", sourceId: event.eventId,
    eventpayload: { rawHash: hash(rawText), event: minimalGatewayFinancial(event) },
    paymentId: prior ? prior.paymentId : paymentId ?? null,
    scopeIds: prior?.scopeIds ?? (paymentId ? await resolveWriterScopes(database, "payment:0", [paymentId]) : []) });
  return { row, store };
}
