import test from "node:test";
import assert from "node:assert/strict";
import { readLanConfig } from "../../src/lan/config.js";
import { startLanService, validateLocalTls } from "../../src/lan/lifecycle.js";
import { createLocalTestDatabase, localFixture } from "./support/lan-local-database.js";
import { insert } from "./support/lan-fixtures.js";
import { randomUUID } from "node:crypto";

const tls = { cert: process.env.EOPD_DESIGN_TEST_CERT, key: process.env.EOPD_DESIGN_TEST_KEY };
const config = { enabled: true, hostname: "clinic.test", port: 0, bind: "127.0.0.1" };

test("foundation mode reads only LAN settings and defaults disabled without any database", () => {
  const env = new Proxy({ LAN_RUNTIME: "disabled" }, { get(target, key) {
    if (!key.startsWith("LAN_")) throw new Error("Attempted cloud environment read");
    return target[key];
  } });
  assert.deepEqual(readLanConfig(env), { enabled: false });
  const values = { LAN_RUNTIME: "foundation", LAN_ORIGIN: "https://clinic.test:8443", LAN_DATABASE_URL: "postgresql://u:p@localhost/eopd_lan",
    LAN_TLS_CERT_PATH: "synthetic-cert-path", LAN_TLS_KEY_PATH: "synthetic-key-path" };
  assert.equal(readLanConfig({ ...values }).port, 8443);
  for (const changed of [{ LAN_RUNTIME: "enabled" }, { LAN_ORIGIN: "http://clinic.test" }, { LAN_ORIGIN: "https://clinic.test/path" },
    { LAN_DATABASE_URL: "postgresql://u:p@cloud.test/eopd_lan" }, { LAN_BIND: "public.test" }, { LAN_TLS_KEY_PATH: "" }]) {
    assert.throws(() => readLanConfig({ ...values, ...changed }));
  }
  assert.throws(() => validateLocalTls({ ...config, hostname: "wrong.test" }, tls));
  assert.throws(() => validateLocalTls(config, tls, new Date("2100-01-01")));
});

test("one local process owns the DB; shutdown/restart preserves journal; lost lock stops HTTPS", async () => {
  const db = await createLocalTestDatabase();
  let service, restarted;
  const handler = () => (_req, res) => { res.writeHead(503); res.end("LOCAL_WORK_NOT_ENABLED"); };
  try {
    const f = await localFixture(db.client);
    await insert(db.client, "LocalOperation", { id: randomUUID(), scopeId: f.scopeId, epoch: "1", grantId: f.grantId,
      sequence: "1", kind: "SYNTHETIC", payloadHash: "a".repeat(64), encryptedPayload: Buffer.alloc(28),
      keyId: "synthetic-key", capturedAt: f.preparedAt });
    service = await startLanService({ ...config, databaseUrl: db.url }, tls, handler);
    await assert.rejects(startLanService({ ...config, databaseUrl: db.url }, tls, handler), /Another LAN process/);
    await service.close();
    assert.equal((await db.client.query('SELECT count(*) FROM "LocalScope"')).rows[0].count, "1");
    let failed;
    const lost = new Promise(resolve => { failed = resolve; });
    restarted = await startLanService({ ...config, databaseUrl: db.url }, tls, handler, failed);
    await db.client.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
      WHERE datname = current_database() AND application_name = 'eopd-lan-foundation'`);
    await Promise.race([lost, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error("Lock loss was not detected")), 5000); timer.unref(); })]);
    await restarted.close();
    assert.equal(restarted.server.listening, false);
    assert.equal(await db.prisma.localScope.count(), 1);
    assert.equal(await db.prisma.localOperation.count(), 1);
  } finally { await service?.close(); await restarted?.close(); await db.close(); }
});
