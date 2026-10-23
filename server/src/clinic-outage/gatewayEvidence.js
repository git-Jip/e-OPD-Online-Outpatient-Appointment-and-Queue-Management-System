import { randomUUID } from "node:crypto";
import { canonical, hash, encryptStorage, decryptStorage } from "../lan/security/envelopes.js";
import { financeGate } from "./application/financeGate.js";

const secretKey = key => /^(headers|authorization|apikey|accesstoken|clientkey|privatekey|secret|token|clientsecret|secretkey|refreshtoken|password)$/.test(key.toLowerCase().replaceAll(/[_-]/g, ""));
const financialFields = new Set(["id", "type", "amount", "currency", "status", "amountdue", "amountpaid", "netamount", "fee", "livemode",
  "paidat", "createdat", "updatedat", "expiresat", "expiredat", "failedat", "paymentintentid", "paymentmethodid", "paymentid", "checkoutsessionid",
  "referencenumber", "receiptnumber", "paymentrecordid", "appointmentid", "medicalrequestid", "financialreference", "code", "quantity",
  "attributes", "data", "paymentintent", "paymentmethod", "payments", "source", "metadata", "lineitems", "paymentmethodallowed",
  "eventid", "eventtype", "checkoutstatus", "resourceid", "paymentattributes", "resourceattributes", "payment", "uncertain", "checkouthistoryid", "billrevision"]);
export function minimalGatewayFinancial(value) {
  if (Array.isArray(value)) return value.map(minimalGatewayFinancial);
  if (value && Object.getPrototypeOf(value) === Object.prototype) return Object.fromEntries(Object.entries(value)
    .filter(([key, child]) => child !== undefined && financialFields.has(key.toLowerCase().replaceAll(/[_-]/g, "")))
    .map(([key, child]) => [key, minimalGatewayFinancial(child)]));
  return value;
}
export function sanitiseGatewayEvidence(value) {
  if (Array.isArray(value)) return value.map(sanitiseGatewayEvidence);
  if (value && Object.getPrototypeOf(value) === Object.prototype) return Object.fromEntries(Object.entries(value)
    .filter(([key, child]) => child !== undefined && !secretKey(key)).map(([key, child]) => [key, sanitiseGatewayEvidence(child)]));
  return value;
}
function payloadBytes(value, depth = 0) {
  if (depth > 100) throw new Error("Gateway evidence nesting exceeds bound.");
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${Array.from(value, child => payloadBytes(child, depth + 1)).join(",")}]`;
  if (value && Object.getPrototypeOf(value) === Object.prototype) return `{${Object.keys(value).sort().map(key => {
    if (secretKey(key)) throw new Error("Gateway evidence must omit credentials and headers.");
    return `${JSON.stringify(key)}:${payloadBytes(value[key], depth + 1)}`;
  }).join(",")}}`;
  return canonical(value);
}
const scopes = ids => {
  if (!Array.isArray(ids) || ids.some(id => !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))) throw new Error("Gateway evidence requires UUID scopes.");
  return [...new Set(ids)].sort();
};
const aad = row => canonical({ id: row.id, sourceKind: row.sourceKind, sourceId: row.sourceId, contentHash: row.contentHash,
  paymentId: row.paymentId, scopeIds: row.scopeIds, keyId: row.keyId });

export function createGatewayEvidence({ database, storage, now = () => new Date() }) {
  return {
    async stage({ sourceKind, sourceId, eventpayload, paymentId = null, scopeIds }) {
      if (!["WEBHOOK", "OUTBOUND_REQUEST", "OUTBOUND_RESULT"].includes(sourceKind) || typeof sourceId !== "string" || !sourceId || sourceId.length > 1000) throw new Error("Invalid gateway evidence identity.");
      const bytes = Buffer.from(payloadBytes(eventpayload));
      if (bytes.length > 2 * 1024 * 1024) throw new Error("Gateway evidence exceeds byte bound.");
      const scopeList = scopes(scopeIds), sourceHash = hash(canonical([sourceKind, sourceId])), contentHash = hash(bytes);
      return database.$transaction(async tx => {
        await financeGate(tx, scopeList);
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${sourceHash},0))`;
        const prior = await tx.lanGatewayEvidence.findMany({ where: { sourceKind, sourceId: sourceHash } });
        const existing = prior.find(row => row.contentHash === contentHash), conflicting = prior.some(row => row.contentHash !== contentHash);
        if (existing && (existing.paymentId !== paymentId || canonical(existing.scopeIds) !== canonical(scopeList))) throw new Error("Gateway evidence binding changed.");
        let row = existing;
        if (!row) {
          const keyId = storage.activeKeyId, binding = { id: randomUUID(), sourceKind, sourceId: sourceHash, contentHash, paymentId, scopeIds: scopeList, keyId };
          const recovery = await tx.lanClinicScope.count({ where: { state: "RECONCILING", ...(scopeList.length ? { id: { in: scopeList } } : {}) } });
          row = await tx.lanGatewayEvidence.create({ data: { ...binding, createdAt: new Date(now()),
            encryptedPayload: encryptStorage(bytes, storage.keys.get(keyId), aad(binding)),
            application: { create: { state: conflicting || recovery ? "REVIEW" : "RECEIVED", updatedAt: new Date(now()) } } } });
        }
        if (conflicting) await tx.lanGatewayApplication.updateMany({ where: { evidenceId: { in: [...prior.map(item => item.id), row.id] }, state: { not: "APPLIED" } }, data: { state: "REVIEW", updatedAt: new Date(now()) } });
        return { ...row, application: await tx.lanGatewayApplication.findUnique({ where: { evidenceId: row.id } }), conflicting };
      });
    },
    async load(id) {
      const row = await database.lanGatewayEvidence.findUnique({ where: { id } });
      if (!row || !storage.keys.has(row.keyId)) throw new Error("Gateway evidence unavailable.");
      const bytes = decryptStorage(row.encryptedPayload, storage.keys.get(row.keyId), aad(row));
      if (bytes.length > 2 * 1024 * 1024 || hash(bytes) !== row.contentHash) throw new Error("Gateway evidence corrupted.");
      return JSON.parse(bytes.toString());
    },
    async applied(tx, id) {
      const row = await tx.lanGatewayEvidence.findUniqueOrThrow({ where: { id } });
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${row.sourceId},0))`;
      // Lock the application version too: a conflict inserted after an RR
      // snapshot updates this row and forces serialization rollback.
      await tx.$queryRaw`SELECT "evidenceId" FROM "LanGatewayApplication" WHERE "evidenceId"=${id}::uuid FOR UPDATE`;
      if (await tx.lanGatewayEvidence.count({ where: { sourceKind: row.sourceKind, sourceId: row.sourceId } }) !== 1) {
        throw Object.assign(new Error("Conflicting provider evidence requires reconciliation."), { code: "GATEWAY_EVIDENCE_REVIEW" });
      }
      return tx.lanGatewayApplication.update({ where: { evidenceId: id }, data: { state: "APPLIED", updatedAt: new Date(now()) } });
    },
    async hasConflict(id) {
      const row = await database.lanGatewayEvidence.findUniqueOrThrow({ where: { id } });
      return await database.lanGatewayEvidence.count({ where: { sourceKind: row.sourceKind, sourceId: row.sourceId } }) > 1;
    },
    markReview: id => database.lanGatewayApplication.updateMany({ where: { evidenceId: id, state: { not: "APPLIED" } }, data: { state: "REVIEW", updatedAt: new Date(now()) } }),
    async pendingForScopes(tx, scopeIds) {
      const ids = scopes(scopeIds);
      if (!ids.length) return false;
      const [row] = await tx.$queryRaw`SELECT EXISTS(SELECT 1 FROM "LanGatewayEvidence" e JOIN "LanGatewayApplication" a ON a."evidenceId"=e.id
        WHERE a.state<>'APPLIED' AND (jsonb_array_length(e."scopeIds")=0 OR e."scopeIds" ?| ${ids}::text[])) AS pending`;
      return row.pending;
    },
  };
}
