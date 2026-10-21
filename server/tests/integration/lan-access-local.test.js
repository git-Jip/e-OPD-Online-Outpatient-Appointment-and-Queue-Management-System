import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { createLocalAccess } from "../../src/lan/security/access.js";
import { createAccessClock } from "../../src/lan/security/clock.js";
import { createCloudAccess } from "../../src/clinic-outage/access.js";
import { hash, canonical } from "../../src/lan/security/envelopes.js";
import { createLocalTestDatabase } from "./support/lan-local-database.js";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { accessFixture, deviceSign } from "./support/lan-access-fixtures.js";

test("local proof-bound sessions reject device/CSRF/replay/body substitution and expire across idle sockets", async () => {
  const cloud = await createCloudTestDatabase(), local = await createLocalTestDatabase();
  try {
    let wall = Date.now(), mono = 0;
    const f = await accessFixture(cloud, wall), clock = createAccessClock({ wall: () => wall, monotonic: () => mono });
    const builder = async () => ({ manifestHash: "a".repeat(64), persist: async () => {} });
    builder.load = async () => ({ synthetic: true });
    const online = createCloudAccess({ database: cloud.prisma, signer: f.signer, buildSnapshot: builder, liveSession: async () => {}, now: () => wall });
    const localService = createLocalAccess({ database: local.prisma, identity: { id: f.serverId, origin: "https://clinic.test", signer: f.appliance },
      cloudKeys: new Map([[f.signer.keyId, f.signer]]), clock, wall: () => wall, monotonic: () => mono,
      exchange: input => online.redeem(input), importSnapshot: async (tx, _snapshot, cap) => tx.localScope.create({ data: {
        id: cap.scopeId, epoch: BigInt(cap.epoch), serverId: cap.serverId, doctorId: cap.doctorId, clinicDate: new Date(cap.clinicDate),
        manifestHash: cap.manifestHash, keyId: "synthetic-key", preparedAt: new Date(cap.issuedAt), expiresAt: new Date(cap.expiresAt),
      } }),
    });
    const challenge = await localService.challenge({ deviceId: f.deviceId, doctorId: f.ids.doctor, publicKey: f.publicKey });
    const prepared = await online.prepare({ ...f.prepare, challenge, deviceProof: deviceSign(f.device, challenge.payload) });
    const deviceProof = deviceSign(f.device, { kind: "REDEEM_DEVICE", codeHash: hash(prepared.code), challengeHash: hash(canonical(challenge)), serverId: f.serverId });
    const bound = await localService.redeem({ challengeId: challenge.payload.id, code: prepared.code, deviceProof });
    await assert.rejects(localService.redeem({ challengeId: challenge.payload.id, code: prepared.code, deviceProof }));
    const nonce = await localService.nonce({ token: bound.token, csrf: bound.csrf, method: "GET", path: "/api/lan/v1/access/status", bodyHash: hash("null") });
    const input = { token: bound.token, csrf: bound.csrf, ...nonce, method: "GET", path: nonce.path,
      signature: deviceSign(f.device, { kind: "LOCAL_REQUEST", protocolVersion: 1, ...nonce }) };
    await assert.rejects(localService.authorize({ ...input, csrf: "wrong" }));
    await assert.rejects(localService.authorize({ ...input, signature: "forged" }));
    await assert.rejects(localService.authorize({ ...input, body: { injected: true } }));
    const status = await localService.authorize(input);
    assert.equal(status.roleCode, "DOCTOR"); assert.equal(status.doctorId, f.ids.doctor); assert.equal(status.writeReady, false);
    await assert.rejects(localService.authorize(input));
    const stored = await local.prisma.localAccessSession.findUnique({ where: { id: bound.sessionId } });
    assert.notEqual(stored.tokenHash, bound.token); assert.notEqual(stored.csrfHash, bound.csrf);
    const logoutToken = "synthetic-logout-token", logoutCsrf = "synthetic-logout-csrf";
    await local.prisma.localAccessSession.create({ data: { ...stored, id: randomUUID(), tokenHash: hash(logoutToken), csrfHash: hash(logoutCsrf) } });
    const logoutNonce = await localService.nonce({ token: logoutToken, csrf: logoutCsrf, method: "POST", path: "/api/lan/v1/access/logout", bodyHash: hash("null") });
    const logoutInput = { token: logoutToken, csrf: logoutCsrf, ...logoutNonce, signature: deviceSign(f.device, { kind: "LOCAL_REQUEST", protocolVersion: 1, ...logoutNonce }) };
    assert.deepEqual(await localService.logout(logoutInput), { locked: true });
    await assert.rejects(localService.nonce({ token: logoutToken, csrf: logoutCsrf, method: "GET", path: nonce.path, bodyHash: hash("null") }));
    wall = bound.expiresAt - 500; mono = 1000; clock.anchor(wall, 0);
    const socketNonce = await localService.nonce({ token: bound.token, csrf: bound.csrf, method: "GET", path: "/api/lan/v1/socket", bodyHash: hash("null") });
    const socketInput = { token: bound.token, csrf: bound.csrf, ...socketNonce, signature: deviceSign(f.device, { kind: "LOCAL_REQUEST", protocolVersion: 1, ...socketNonce }) };
    const socket = new EventEmitter();
    const disconnected = new Promise(resolve => { socket.disconnect = () => { socket.emit("disconnect"); resolve(); }; });
    await localService.socket(socket, socketInput);
    wall += 500; mono += 500;
    await Promise.race([disconnected, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error("Expired socket remained open")), 1500); timer.unref(); })]);
    await assert.rejects(localService.nonce({ token: bound.token, csrf: bound.csrf, method: "GET", path: nonce.path, bodyHash: hash("null") }));
    assert.equal(await local.prisma.localGrant.count(), 1);
    assert.equal(await local.prisma.localOperation.count(), 0);
    assert.throws(() => createAccessClock().now());
  } finally { await local.close(); await cloud.close(); }
});
