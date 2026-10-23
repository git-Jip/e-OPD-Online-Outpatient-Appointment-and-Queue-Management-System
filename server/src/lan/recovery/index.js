import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { encryptToFile, decryptToFile } from "../../services/offsiteBackupCrypto.js";
import { canonical } from "../security/envelopes.js";
import { localDatabaseUrl } from "../databaseUrl.js";
import { dumpDatabase, restoreDatabase, recoveryDatabaseUrl } from "./postgres.js";
import { captureManifest, validateManifest, validateStorageKeys, validateRecoveryKey, inventory, digest,
  MAX_ARCHIVE_BYTES, MAX_METADATA_BYTES } from "./manifest.js";
import { verifyRecoveryStorage } from "./storage.js";
import { assertRecoveryCatalog } from "./catalog.js";

async function temporary(work) {
  const root = await fs.mkdtemp(path.join(tmpdir(), "eopd-lan-recovery-"));
  const relative = path.relative(tmpdir(), root);
  if (!relative.startsWith("eopd-lan-recovery-") || relative.includes(path.sep)) throw new Error("Unsafe recovery cleanup path.");
  try { await fs.chmod(root, 0o700); return await work(root); }
  finally { await fs.rm(root, { recursive: true, force: true }); }
}

async function fileDigest(file) {
  const { createHash } = await import("node:crypto");
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function withClient(url, work) {
  const client = new pg.Client({ connectionString: localDatabaseUrl(url), connectionTimeoutMillis: 5000, options: "-c timezone=UTC" });
  await client.connect();
  try { return await work(client); } finally { await client.end(); }
}

/** Full committed LAN snapshot. The separate recovery key must be escrowed, never stored beside the artifact. */
export async function createLanRecoverySnapshot({ databaseUrl, destination, recoveryKey, storageKeys, expectedServerId }) {
  const secret = validateRecoveryKey(recoveryKey);
  return temporary(root => withClient(databaseUrl, async client => {
    let committed = false;
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const snapshot = (await client.query("SELECT pg_export_snapshot() AS id")).rows[0].id;
      const manifest = await captureManifest(client);
      if (manifest.serverId !== expectedServerId) throw new Error("Backup appliance identity mismatch.");
      validateStorageKeys(storageKeys, manifest.keyIds);
      await verifyRecoveryStorage(client, storageKeys);
      const dump = path.join(root, "database.dump"), encrypted = path.join(root, "snapshot.enc");
      await dumpDatabase(databaseUrl, dump, snapshot);
      await client.query("COMMIT"); committed = true;
      const dumpSize = (await fs.stat(dump)).size;
      if (dumpSize > MAX_ARCHIVE_BYTES) throw new Error("Backup exceeds the supported archive bound.");
      Object.assign(manifest, { dumpHash: await fileDigest(dump), dumpSize });
      const metadata = Buffer.from(canonical({ manifest, storageKeys }));
      if (metadata.length > MAX_METADATA_BYTES) throw new Error("Backup metadata exceeds the supported bound.");
      const prefix = Buffer.alloc(4); prefix.writeUInt32BE(metadata.length);
      async function* packageBytes() { yield prefix; yield metadata; yield* createReadStream(dump); }
      const result = await encryptToFile(Readable.from(packageBytes()), encrypted, secret);
      // Copy across volumes only to a private staging directory on the backup device.
      const stagingParent = path.dirname(path.resolve(destination));
      const staging = await fs.mkdtemp(path.join(stagingParent, ".eopd-lan-encrypted-"));
      if (path.dirname(staging) !== stagingParent || !path.basename(staging).startsWith(".eopd-lan-encrypted-")) throw new Error("Unsafe encrypted staging path.");
      try {
        const staged = path.join(staging, "complete.enc");
        await fs.copyFile(encrypted, staged);
        await fs.chmod(staged, 0o600);
        const handle = await fs.open(staged, "r+");
        try { await handle.sync(); } finally { await handle.close(); }
        await fs.link(staged, destination); // Atomic publication; never replace an existing backup.
      } finally { await fs.rm(staging, { recursive: true, force: true }); }
      return { format: manifest.format, version: 1, encryptedSha256: result.encryptedSha256,
        encryptedSize: result.encryptedSize, tableCount: manifest.tables.length,
        operationCount: manifest.tables.find(item => item.table === "LocalOperation").count, writerReady: false };
    } finally { if (!committed) await client.query("ROLLBACK").catch(() => {}); }
  }));
}

async function unpack(file, root) {
  const handle = await fs.open(file, "r");
  let metadata, offset;
  try {
    const prefix = Buffer.alloc(4), first = await handle.read(prefix, 0, 4, 0);
    const size = prefix.readUInt32BE(0);
    if (first.bytesRead !== 4 || size === 0 || size > MAX_METADATA_BYTES) throw new Error("Invalid recovery metadata bound.");
    const bytes = Buffer.alloc(size), read = await handle.read(bytes, 0, size, 4);
    if (read.bytesRead !== size) throw new Error("Truncated recovery metadata.");
    metadata = JSON.parse(bytes); offset = 4 + size;
  } finally { await handle.close(); }
  if (!Number.isSafeInteger(metadata?.manifest?.dumpSize) || metadata.manifest.dumpSize < 1 ||
    metadata.manifest.dumpSize > MAX_ARCHIVE_BYTES || (await fs.stat(file)).size !== offset + metadata.manifest.dumpSize) {
    throw new Error("Invalid recovery dump bound.");
  }
  const dump = path.join(root, "database.dump");
  const { createWriteStream } = await import("node:fs");
  await pipeline(createReadStream(file, { start: offset }), createWriteStream(dump, { flags: "wx", mode: 0o600 }));
  if (await fileDigest(dump) !== metadata.manifest.dumpHash) throw new Error("Recovery dump checksum mismatch.");
  return { ...metadata, dump };
}

async function verifyCloud(manifest, callback) {
  if (typeof callback !== "function") throw new Error("Fresh authenticated cloud epoch verification is required.");
  const latest = new Map();
  for (const scope of manifest.scopes) {
    if (!latest.has(scope.id) || BigInt(scope.epoch) > BigInt(latest.get(scope.id).epoch)) latest.set(scope.id, scope);
  }
  const scopes = [...latest.values()]; // Retained sealed epochs must not be mistaken for the current cloud owner.
  const nonce = randomUUID(), observed = await callback({ serverId: manifest.serverId, scopes, nonce });
  const now = Date.now();
  if (observed?.verified !== true || observed.nonce !== nonce || observed.serverId !== manifest.serverId ||
    !Number.isSafeInteger(observed.observedAt) || observed.observedAt > now + 5000 || observed.observedAt < now - 30000 ||
    !Array.isArray(observed.epochs) || scopes.some(scope => !observed.epochs.some(item => item.scopeId === scope.id && item.epoch === scope.epoch))) {
    throw new Error("Cloud epoch is stale, changed or unverifiable; restore remains blocked.");
  }
}

/** Restores only a quarantined, read-only rehearsal database. This API has no promotion operation. */
export async function restoreLanRecoverySnapshot({ artifact, databaseUrl, recoveryKey, expectedServerId, expectedEncryptedSha256,
  verifyCloudEpoch, onRecoveredKeys }) {
  const target = recoveryDatabaseUrl(databaseUrl), secret = validateRecoveryKey(recoveryKey);
  const size = (await fs.stat(artifact)).size;
  if (size < 1 || size > MAX_ARCHIVE_BYTES + MAX_METADATA_BYTES + 100) throw new Error("Recovery artifact exceeds the supported bound.");
  return temporary(async root => {
    const plaintext = path.join(root, "package.bin");
    // Authenticate the complete artifact before invoking PostgreSQL with any restored bytes.
    await decryptToFile(artifact, plaintext, secret, { encryptedSha256: expectedEncryptedSha256 });
    const { manifest, storageKeys, dump } = await unpack(plaintext, root);
    await validateManifest(manifest, expectedServerId);
    validateStorageKeys(storageKeys, manifest.keyIds);
    await verifyCloud(manifest, verifyCloudEpoch);
    return withClient(target, async client => {
      const locked = (await client.query("SELECT pg_try_advisory_lock(1818324556, 1) AS acquired")).rows[0].acquired;
      if (!locked) throw new Error("Recovery target is owned by another process.");
      const objects = (await client.query("SELECT count(*)::int AS count FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema' AND c.relkind IN ('r','p','v','m','S')")).rows[0].count;
      if (objects !== 0 || (await client.query("SELECT count(*)::int AS count FROM pg_namespace WHERE nspname = 'lan_recovery'")).rows[0].count) {
        throw new Error("Recovery target must be empty; existing evidence is never replaced.");
      }
      await restoreDatabase(target, dump);
      await assertRecoveryCatalog(client, manifest.contract, "lan_recovery");
      const tables = await inventory(client, "lan_recovery");
      if (canonical(tables) !== canonical(manifest.tables)) throw new Error("Restored evidence inventory differs; database remains quarantined.");
      await verifyRecoveryStorage(client, storageKeys, "lan_recovery");
      if (onRecoveredKeys) await onRecoveredKeys(storageKeys);
      return { format: manifest.format, version: 1, restoredTableCount: tables.length,
        operationCount: tables.find(item => item.table === "LocalOperation").count,
        evidenceHash: digest(canonical(tables)), quarantined: true, writerReady: false, cloudEpochVerified: true };
    });
  });
}
