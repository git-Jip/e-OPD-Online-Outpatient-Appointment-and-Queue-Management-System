import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { localDatabaseUrl } from "../../src/lan/databaseUrl.js";
import { createLocalTestDatabase, localFixture } from "./support/lan-local-database.js";
import { insert } from "./support/lan-fixtures.js";

test("LAN config refuses cloud databases and never falls back", () => {
  for (const value of [undefined, "postgresql://u:p@cloud.test/eopd_lan", "postgresql://u:p@localhost/clinic",
    "postgresql://u:p@127.0.0.1/eopd_lan?host=remote", "postgresql://u:p@localhost/eopd_lan?options=-crole=admin"]) {
    assert.throws(() => localDatabaseUrl(value));
  }
  assert.match(localDatabaseUrl("postgresql://u:p@localhost/eopd_lan?schema=public"), /127\.0\.0\.1\/eopd_lan$/);
});

test("local schema retains each epoch, contiguous immutable operations and same-epoch dependencies", async () => {
  const db = await createLocalTestDatabase();
  try {
    const f = await localFixture(db.client), other = await localFixture(db.client);
    const localScope = await db.prisma.localScope.findUnique({ where: { id_epoch: { id: f.scopeId, epoch: 1n } } });
    assert.equal(+localScope.preparedAt, +f.preparedAt, "host timezone must not shift capability times");
    assert.equal((await db.prisma.$queryRaw`SHOW timezone`)[0].TimeZone, "UTC");
    const operation = { id: randomUUID(), scopeId: f.scopeId, epoch: "1", grantId: f.grantId, sequence: "1",
      kind: "SYNTHETIC", payloadHash: "a".repeat(64), encryptedPayload: Buffer.alloc(28), keyId: "synthetic-key", capturedAt: f.preparedAt };
    await assert.rejects(insert(db.client, "LocalOperation", { ...operation, sequence: "2" }));
    await insert(db.client, "LocalOperation", operation);
    await assert.rejects(db.client.query('UPDATE "LocalScope" SET "journalSequence" = 2 WHERE id = $1', [f.scopeId]));
    await assert.rejects(db.client.query('DELETE FROM "LocalOperation" WHERE id = $1', [operation.id]));
    await assert.rejects(insert(db.client, "LocalOperation", { ...operation, id: randomUUID(), sequence: "2", grantId: other.grantId }));
    const next = { ...operation, id: randomUUID(), sequence: "2" };
    await insert(db.client, "LocalOperation", next);
    await insert(db.client, "LocalDependency", { scopeId: f.scopeId, epoch: "1", operationId: next.id, dependsOnId: operation.id });
    await assert.rejects(insert(db.client, "LocalDependency", { scopeId: f.scopeId, epoch: "1", operationId: operation.id, dependsOnId: next.id }));
    await db.client.query('UPDATE "LocalScope" SET state = \'EXPIRED\' WHERE id = $1', [f.scopeId]);
    await db.client.query('INSERT INTO "LocalScope" SELECT id, "serverId", "doctorId", "clinicDate", 2, checkpoint, 0, \'PREPARING\', "manifestHash", "protocolVersion", "snapshotVersion", "encryptedSnapshot", "keyId", "preparedAt", "expiresAt" FROM "LocalScope" WHERE id = $1', [f.scopeId]);
    assert.equal((await db.client.query('SELECT count(*) FROM "LocalOperation"')).rows[0].count, "2");
    assert.equal((await db.client.query('SELECT count(*) FROM "LocalScope" WHERE id = $1', [f.scopeId])).rows[0].count, "2");
    assert.equal((await db.client.query('SELECT to_regclass(\'"Appointment"\') AS name')).rows[0].name, null);
  } finally { await db.close(); }
});
