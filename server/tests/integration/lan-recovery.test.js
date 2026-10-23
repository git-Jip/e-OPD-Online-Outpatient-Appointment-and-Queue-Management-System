import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createLanRecoverySnapshot, restoreLanRecoverySnapshot } from "../../src/lan/recovery/index.js";
import { canonical, hash, encryptStorage, decryptStorage } from "../../src/lan/security/envelopes.js";
import { openLocalDatabase } from "../../src/lan/database.js";
import { decryptToFile, encryptToFile } from "../../src/services/offsiteBackupCrypto.js";
import { Readable } from "node:stream";
import { validateRecoveryKey, digest } from "../../src/lan/recovery/manifest.js";
import { createLocalTestDatabase, localFixture } from "./support/lan-local-database.js";
import { createLanTestDatabase } from "./support/lan-test-database.js";
import { insert } from "./support/lan-fixtures.js";

const cloudEpoch = async request => ({ ...request, verified: true, observedAt: Date.now(),
  epochs: request.scopes.map(scope => ({ scopeId: scope.id, epoch: scope.epoch })) });

async function fixture() {
  const source = await createLocalTestDatabase(), targets = [];
  const root = await fs.mkdtemp(path.join(tmpdir(), "eopd-lan-recovery-test-"));
  const f = await localFixture(source.client), key = randomBytes(32), recoveryKey = randomBytes(32).toString("base64url");
  const serverId = (await source.client.query('SELECT "serverId" FROM "LocalScope" WHERE id = $1', [f.scopeId])).rows[0].serverId;
  const storageKeys = { activeKeyId: "synthetic-key", keys: { "synthetic-key": key.toString("base64") } };
  async function operation(sequence) {
    const id = randomUUID(), payload = { patient: "Synthetic sensitive patient", diagnosis: "Synthetic private diagnosis", sequence };
    const row = { id, scopeId: f.scopeId, epoch: "1", grantId: f.grantId, sequence: String(sequence),
      kind: "SYNTHETIC", payloadHash: hash(canonical(payload)), encryptedPayload: encryptStorage(payload, key, `LOCAL_OPERATION:${id}`),
      keyId: "synthetic-key", capturedAt: f.preparedAt };
    await insert(source.client, "LocalOperation", row);
    return { ...row, payload };
  }
  const first = await operation(1), pending = await operation(2), receiptId = randomUUID();
  await insert(source.client, "LocalSyncAck", { operationId: first.id, receiptId, payloadHash: first.payloadHash,
    state: "REVIEW", receivedAt: f.preparedAt, updatedAt: f.preparedAt });
  await source.client.query('CREATE TABLE "RetiredEvidence" (id uuid PRIMARY KEY, bytes bytea NOT NULL)');
  const legacy = randomBytes(100);
  await source.client.query('INSERT INTO "RetiredEvidence" VALUES ($1, $2)', [randomUUID(), legacy]);
  const artifact = path.join(root, "clinic.enc");
  const backup = await createLanRecoverySnapshot({ databaseUrl: source.url, destination: artifact, recoveryKey, storageKeys, expectedServerId: serverId });
  return { source, root, f, key, recoveryKey, serverId, storageKeys, first, pending, receiptId, legacy, artifact, backup, operation,
    async target() { const target = await createLanTestDatabase(); targets.push(target); return target; },
    async close() {
      for (const target of targets) await target.close();
      await source.close();
      const relative = path.relative(tmpdir(), root);
      if (relative.startsWith("eopd-lan-recovery-test-") && !relative.includes(path.sep)) await fs.rm(root, { recursive: true, force: true });
    } };
}

test("encrypted committed LAN snapshot recovers keys, unsynced journal, receipt identity and retained legacy bytes in quarantine", async () => {
  const f = await fixture();
  try {
    assert.equal(f.backup.operationCount, "2");
    assert.equal(f.backup.writerReady, false);
    const ciphertext = await fs.readFile(f.artifact);
    assert.equal(ciphertext.includes("Synthetic sensitive patient"), false);
    assert.equal(ciphertext.includes(f.key.toString("base64")), false);
    await f.operation(3); // The backup is a committed snapshot, not a claim about later saves.
    const target = await f.target();
    let recovered;
    const result = await restoreLanRecoverySnapshot({ artifact: f.artifact, databaseUrl: target.url, recoveryKey: f.recoveryKey,
      expectedServerId: f.serverId, expectedEncryptedSha256: f.backup.encryptedSha256, verifyCloudEpoch: cloudEpoch,
      onRecoveredKeys: keys => { recovered = keys; } });
    assert.equal(result.quarantined, true);
    assert.equal(result.writerReady, false);
    assert.equal(result.operationCount, "2");
    assert.deepEqual(recovered, f.storageKeys);
    const rows = (await target.client.query('SELECT * FROM lan_recovery."LocalOperation" ORDER BY sequence')).rows;
    assert.deepEqual(rows.map(row => row.id), [f.first.id, f.pending.id]);
    const restored = JSON.parse(decryptStorage(rows[1].encryptedPayload, Buffer.from(recovered.keys["synthetic-key"], "base64"), `LOCAL_OPERATION:${rows[1].id}`));
    assert.deepEqual(restored, f.pending.payload);
    assert.equal((await target.client.query('SELECT "receiptId" FROM lan_recovery."LocalSyncAck"')).rows[0].receiptId, f.receiptId);
    assert.deepEqual((await target.client.query('SELECT bytes FROM lan_recovery."RetiredEvidence"')).rows[0].bytes, f.legacy);
    assert.equal((await target.client.query('SELECT count(*) FROM lan_recovery."LocalOperation" o LEFT JOIN lan_recovery."LocalSyncAck" a ON a."operationId"=o.id WHERE a."operationId" IS NULL')).rows[0].count, "1");
    await assert.rejects(target.client.query('UPDATE lan_recovery."LocalScope" SET state=\'LOCAL\''), /read-only/);
    await assert.rejects(target.client.query('TRUNCATE lan_recovery."RetiredEvidence"'), /read-only/);
    await assert.rejects(openLocalDatabase(target.url, () => {}), /LAN-only schema/);
    await assert.rejects(restoreLanRecoverySnapshot({ artifact: f.artifact, databaseUrl: target.url, recoveryKey: f.recoveryKey,
      expectedServerId: f.serverId, verifyCloudEpoch: cloudEpoch }), /must be empty/);
    assert.equal((await f.source.client.query('SELECT count(*) FROM "LocalOperation"')).rows[0].count, "3");
  } finally { await f.close(); }
});

test("recovery rejects a wrong key, tampering, changed epoch, stale cloud evidence, missing keys and identity mismatch without changing the target", async () => {
  const f = await fixture();
  try {
    const target = await f.target();
    const options = { artifact: f.artifact, databaseUrl: target.url, recoveryKey: f.recoveryKey, expectedServerId: f.serverId, verifyCloudEpoch: cloudEpoch };
    await assert.rejects(restoreLanRecoverySnapshot({ ...options, recoveryKey: randomBytes(32).toString("base64url") }));
    await assert.rejects(restoreLanRecoverySnapshot({ ...options, expectedServerId: randomUUID() }), /identity/);
    await assert.rejects(restoreLanRecoverySnapshot({ ...options, verifyCloudEpoch: undefined }), /cloud epoch/);
    await assert.rejects(restoreLanRecoverySnapshot({ ...options, verifyCloudEpoch: async request => ({ ...await cloudEpoch(request), epochs: [] }) }), /Cloud epoch/);
    await assert.rejects(restoreLanRecoverySnapshot({ ...options, verifyCloudEpoch: async request => ({ ...await cloudEpoch(request), observedAt: Date.now() - 60000 }) }), /Cloud epoch/);
    const bytes = await fs.readFile(f.artifact); bytes[bytes.length - 20] ^= 1;
    const tampered = path.join(f.root, "tampered.enc"); await fs.writeFile(tampered, bytes);
    await assert.rejects(restoreLanRecoverySnapshot({ ...options, artifact: tampered }));
    assert.equal((await target.client.query("SELECT count(*) FROM pg_tables WHERE schemaname = 'public'")).rows[0].count, "0");
    await assert.rejects(createLanRecoverySnapshot({ databaseUrl: f.source.url, destination: path.join(f.root, "missing.enc"),
      recoveryKey: f.recoveryKey, storageKeys: { activeKeyId: "other", keys: { other: randomBytes(32).toString("base64") } }, expectedServerId: f.serverId }), /missing.*storage key/);
    const original = await fs.readFile(f.artifact);
    await assert.rejects(createLanRecoverySnapshot({ databaseUrl: f.source.url, destination: f.artifact,
      recoveryKey: f.recoveryKey, storageKeys: f.storageKeys, expectedServerId: f.serverId }));
    assert.deepEqual(await fs.readFile(f.artifact), original, "an existing backup must never be replaced or deleted");
  } finally { await f.close(); }
});

test("retained historical epochs are preserved and a failed archive restore rolls back before exposing a writer schema", async () => {
  const f = await fixture();
  try {
    await f.source.client.query('UPDATE "LocalScope" SET state=\'EXPIRED\' WHERE id=$1', [f.f.scopeId]);
    await f.source.client.query(`INSERT INTO "LocalScope" SELECT id, "serverId", "doctorId", "clinicDate", 2, checkpoint, 0,
      'PREPARING', "manifestHash", "protocolVersion", "snapshotVersion", "encryptedSnapshot", "keyId", "preparedAt", "expiresAt"
      FROM "LocalScope" WHERE id=$1 AND epoch=1`, [f.f.scopeId]);
    const archive = path.join(f.root, "epoch-history.enc");
    await createLanRecoverySnapshot({ databaseUrl: f.source.url, destination: archive, recoveryKey: f.recoveryKey,
      storageKeys: f.storageKeys, expectedServerId: f.serverId });
    const target = await f.target();
    await restoreLanRecoverySnapshot({ artifact: archive, databaseUrl: target.url, recoveryKey: f.recoveryKey, expectedServerId: f.serverId,
      verifyCloudEpoch: async request => {
        assert.equal(request.scopes.length, 1); assert.equal(request.scopes[0].epoch, "2");
        return cloudEpoch(request);
      } });
    assert.equal((await target.client.query('SELECT count(*) FROM lan_recovery."LocalScope"')).rows[0].count, "2");
    const packagePath = path.join(f.root, "package.bin");
    await decryptToFile(archive, packagePath, validateRecoveryKey(f.recoveryKey));
    const bytes = await fs.readFile(packagePath), length = bytes.readUInt32BE(0);
    const metadata = JSON.parse(bytes.subarray(4, 4 + length)), dump = Buffer.from(bytes.subarray(4 + length));
    dump[0] ^= 1; metadata.manifest.dumpHash = digest(dump);
    const changed = Buffer.from(canonical(metadata)), prefix = Buffer.alloc(4); prefix.writeUInt32BE(changed.length);
    const invalid = path.join(f.root, "invalid-archive.enc");
    await encryptToFile(Readable.from([prefix, changed, dump]), invalid, validateRecoveryKey(f.recoveryKey));
    const empty = await f.target();
    await assert.rejects(restoreLanRecoverySnapshot({ artifact: invalid, databaseUrl: empty.url, recoveryKey: f.recoveryKey,
      expectedServerId: f.serverId, verifyCloudEpoch: cloudEpoch }), /PostgreSQL operation failed/);
    assert.equal((await empty.client.query("SELECT count(*) FROM pg_tables WHERE schemaname IN ('public','lan_recovery')")).rows[0].count, "0");
    assert.equal((await empty.client.query("SELECT count(*) FROM pg_namespace WHERE nspname='lan_recovery'")).rows[0].count, "0");
    assert.equal((await empty.client.query("SELECT count(*) FROM pg_namespace WHERE nspname='public'")).rows[0].count, "1", "the entire failed restore transaction rolls back");
  } finally { await f.close(); }
});

for (const [name, sql] of [
  ["table", 'DROP TABLE "LocalHandover" CASCADE'],
  ["column", 'ALTER TABLE "LocalHandover" DROP COLUMN completed CASCADE'],
  ["guard", 'ALTER TABLE "LocalOperation" DISABLE TRIGGER "LocalOperation_immutable"'],
  ["body", 'CREATE OR REPLACE FUNCTION "LocalEvidence_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$'],
]) test(`backup publication refuses incompatible ${name} evidence even when source migration files are current`, async () => {
  const f = await fixture();
  try {
    const options = { databaseUrl: f.source.url, recoveryKey: f.recoveryKey, storageKeys: f.storageKeys, expectedServerId: f.serverId };
    // Migration-owner mutation is limited to this owned disposable fixture.
    await f.source.client.query(sql);
    const destination = path.join(f.root, `${name}.enc`);
    await assert.rejects(createLanRecoverySnapshot({ ...options, destination }), /Live LAN schema or required guards/);
    await assert.rejects(fs.access(destination));
  } finally { await f.close(); }
});
