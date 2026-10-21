import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { canonical } from "../security/envelopes.js";
import { assertRecoveryCatalog } from "./catalog.js";

export const digest = value => createHash("sha256").update(value).digest("hex");
export const sourceDigest = value => digest(String(value).replaceAll("\r\n", "\n"));
export const identifier = value => `"${value.replaceAll('"', '""')}"`;
export const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;
export const MAX_METADATA_BYTES = 1024 * 1024;

export async function recoveryContract() {
  const directory = new URL("../../../prisma/lan/migrations/", import.meta.url);
  const names = (await readdir(directory, { withFileTypes: true })).filter(item => item.isDirectory()).map(item => item.name).sort();
  const migrations = await Promise.all(names.map(async name => ({ name,
    sha256: sourceDigest(await readFile(new URL(`${name}/migration.sql`, directory), "utf8")) })));
  return { protocolVersion: 1, snapshotVersion: 1,
    schemaHash: sourceDigest(await readFile(new URL("../../../prisma/lan/schema.prisma", import.meta.url), "utf8")), migrations };
}

export function validateRecoveryKey(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(value) || Buffer.from(value, "base64url").length !== 32) {
    throw new Error("A separately escrowed random 32-byte recovery key is required.");
  }
  return `eopd-lan-recovery-v1:${value}`;
}

export function validateStorageKeys(storage, keyIds) {
  if (!storage || !storage.keys || Object.keys(storage.keys).length > 10 || !Object.hasOwn(storage.keys, storage.activeKeyId)) {
    throw new Error("Bounded recovery storage keys are required.");
  }
  for (const [id, encoded] of Object.entries(storage.keys)) {
    const key = Buffer.from(encoded, "base64");
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id) || key.length !== 32 || key.toString("base64") !== encoded) throw new Error("Invalid recovery storage key.");
  }
  if (keyIds.some(id => !Object.hasOwn(storage.keys, id))) throw new Error("Backup is missing a retained storage key.");
}

export async function inventory(client, schema = "public") {
  if (!["public", "lan_recovery"].includes(schema)) throw new Error("Invalid recovery schema.");
  const tables = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname = $1 ORDER BY tablename", [schema])).rows.map(row => row.tablename);
  if (!tables.includes("LocalScope") || !tables.includes("LocalOperation") || !tables.includes("LocalSyncAck") ||
    tables.includes("Appointment") || tables.length > 100) throw new Error("Recovery requires a bounded LAN-only database.");
  const result = [];
  for (const table of tables) {
    const rows = await client.query(`SELECT count(*)::text AS count,
      encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text, E'\\n' ORDER BY to_jsonb(t)::text), ''), 'UTF8')), 'hex') AS hash
      FROM ${identifier(schema)}.${identifier(table)} t`);
    if (BigInt(rows.rows[0].count) > 1000000n) throw new Error("Recovery table exceeds the supported bound.");
    result.push({ table, ...rows.rows[0] });
  }
  return result;
}

export async function captureManifest(client) {
  const contract = await recoveryContract(), catalogHash = await assertRecoveryCatalog(client, contract);
  const scopes = (await client.query('SELECT id, "serverId", epoch::text, "journalSequence"::text, checkpoint::text, "protocolVersion", "snapshotVersion" FROM "LocalScope" ORDER BY id, epoch')).rows;
  if (!scopes.length || scopes.length > 1000 || scopes.some(scope => scope.protocolVersion !== 1 || scope.snapshotVersion !== 1)) throw new Error("Prepared compatible scope evidence is required.");
  const incomplete = (await client.query(`SELECT s.id FROM "LocalScope" s LEFT JOIN "LocalOperation" o ON o."scopeId" = s.id AND o.epoch = s.epoch
    GROUP BY s.id, s.epoch HAVING count(o.id) <> s."journalSequence" OR coalesce(max(o.sequence), 0) <> s."journalSequence"`)).rows;
  if (incomplete.length) throw new Error("The retained journal is incomplete; recovery evidence must be investigated.");
  const serverIds = [...new Set(scopes.map(scope => scope.serverId))];
  if (serverIds.length !== 1) throw new Error("Recovery cannot combine appliance identities.");
  const tables = await inventory(client);
  const keyIds = (await client.query(`SELECT DISTINCT "keyId" FROM (
    SELECT "keyId" FROM "LocalScope" UNION ALL SELECT "keyId" FROM "LocalOperation"
    UNION ALL SELECT "keyId" FROM "LocalPreparedSnapshot" UNION ALL SELECT "keyId" FROM "LocalClinicVisit" WHERE "keyId" IS NOT NULL
    UNION ALL SELECT "keyId" FROM "LocalDiagnosisRevision" UNION ALL SELECT "keyId" FROM "LocalRegistrationDraftRevision"
    UNION ALL SELECT "keyId" FROM "LocalBillRevision") keys ORDER BY "keyId"`)).rows.map(row => row.keyId);
  return { format: "EOPD_LAN_RECOVERY", version: 1, createdAt: new Date().toISOString(),
    contract, catalogHash, serverId: serverIds[0], scopes, tables, keyIds };
}

export async function validateManifest(manifest, expectedServerId) {
  if (manifest?.format !== "EOPD_LAN_RECOVERY" || manifest.version !== 1 || manifest.serverId !== expectedServerId ||
    canonical(manifest.contract) !== canonical(await recoveryContract()) || !Array.isArray(manifest.scopes) ||
    !manifest.scopes.length || manifest.scopes.length > 1000 || manifest.scopes.some(scope => scope.serverId !== expectedServerId ||
      scope.protocolVersion !== 1 || scope.snapshotVersion !== 1) || !/^[a-f0-9]{64}$/.test(manifest.dumpHash) ||
    !/^[a-f0-9]{64}$/.test(manifest.catalogHash)) {
    throw new Error("Recovery identity, version or schema contract mismatch.");
  }
}
