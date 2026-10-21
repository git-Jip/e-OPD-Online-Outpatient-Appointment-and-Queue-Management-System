import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import express from "express";
import { canonical, hash, randomSecret } from "../../../src/lan/security/envelopes.js";
import { signedControl } from "../../../src/clinic-outage/authorityProtocol.js";
import { createCloudSync } from "../../../src/clinic-outage/sync.js";
import { createCloudSyncRouter } from "../../../src/clinic-outage/syncRouter.js";
import { exportOperation } from "../../../src/lan/sync/sender.js";
import { createCloudExchange } from "../../../src/lan/connection/exchange.js";

export function syncFixture(x, { now = () => x.at, database = x.cloud.prisma } = {}) {
  const storage = { activeKeyId: "cloud-sync", keys: new Map([["cloud-sync", randomBytes(32)]]) };
  const service = createCloudSync({ database, signer: x.f.signer, storage, now });
  const request = (operations, action = "submit", overrides = {}) => ({ operations: structuredClone(operations), proof: signedControl({ kind: action === "submit" ? "LAN_SYNC_SUBMIT" : "LAN_SYNC_STATUS",
    schemaVersion: 1, issuer: x.f.serverId, audience: "eopd-cloud:lan-sync", serverId: x.f.serverId, scopeId: x.f.scopeId, epoch: "1",
    bootId: x.queueOptions.bootId, requestNonce: randomSecret(), dataHash: hash(canonical(operations)), ...overrides }, x.f.appliance, now()) });
  return { service, storage, request, rows: async () => (await x.local.prisma.localOperation.findMany({ orderBy: { sequence: "asc" }, include: { dependencies: true } }))
    .map(row => exportOperation(row, x.queueOptions.storage)) };
}
export async function syncHttp(service, enabled = () => true) {
  const app = express(); app.use("/api/lan-sync/v1", createCloudSyncRouter({ enabled, serviceFactory: async () => service }));
  const server = createServer(app); await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, exchange: createCloudExchange("https://synthetic-cloud.test", (url, options) => fetch(`${origin}${new URL(url).pathname}`, options), { sync: true }),
    close: async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); } };
}
