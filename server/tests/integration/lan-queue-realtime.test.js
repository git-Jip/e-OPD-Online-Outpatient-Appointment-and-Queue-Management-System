import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { io } from "../../../client/node_modules/socket.io-client/build/esm/index.js";
import { createQueueFixture } from "./support/lan-queue-fixture.js";
import { deviceSign } from "./support/lan-access-fixtures.js";
import { hash } from "../../src/lan/security/envelopes.js";
import { attachQueueRealtime } from "../../src/lan/queue/realtime.js";

function event(socket, name) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Missing ${name}`)), 4000); timer.unref();
    socket.once(name, value => { clearTimeout(timer); resolve(value); });
  });
}

test("committed revisions stay in the prepared clinic; forged rooms, replay, revoked sessions and expiry receive no updates", async () => {
  const server = createServer(); await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  let x, stop;
  const sockets = [];
  try {
    x = await createQueueFixture({ origin });
    stop = attachQueueRealtime(server, { access: x.access, queue: x.queue, origin, isAlive: () => true });
    async function authFor(name) {
      const actor = x.actors[name];
      const nonce = await x.access.nonce({ token: actor.bound.token, csrf: actor.bound.csrf, method: "GET", path: "/api/lan/v1/socket", bodyHash: hash("null") });
      return { csrf: actor.bound.csrf, proof: { nonceId: nonce.nonceId, nonce: nonce.nonce,
        signature: deviceSign(actor.device, { kind: "LOCAL_REQUEST", protocolVersion: 1, ...nonce }) } };
    }
    function socketFor(name, auth, suppliedOrigin = origin) {
      const socket = io(origin, { path: "/api/lan/v1/socket.io", transports: ["websocket"], forceNew: true, autoConnect: false, reconnection: false,
        extraHeaders: { Origin: suppliedOrigin, Cookie: `__Host-eopd_lan=${x.actors[name].bound.token}` }, auth });
      sockets.push(socket); return socket;
    }
    const secretaryAuth = await authFor("secretary"), secretary = socketFor("secretary", secretaryAuth);
    const connected = event(secretary, "connect"); secretary.connect(); await connected;
    const doctor = socketFor("doctor", await authFor("doctor"));
    const doctorConnected = event(doctor, "connect"); doctor.connect(); await doctorConnected;
    for (const [name, auth, suppliedOrigin] of [
      ["secretary", secretaryAuth, origin],
      ["secretary2", { ...await authFor("secretary2"), doctorId: randomUUID() }, origin],
      ["secretary2", await authFor("secretary2"), "https://another-clinic.test"],
      ["staff", await authFor("doctor"), origin],
    ]) {
      const invalid = socketFor(name, auth, suppliedOrigin);
      const rejected = event(invalid, "connect_error"); invalid.connect(); await rejected;
      assert.equal(invalid.connected, false); invalid.disconnect();
    }
    const initial = await x.snapshot(), changed = event(doctor, "queue:changed"), received = event(secretary, "queue:changed");
    // An arbitrary client event never selects another doctor room.
    doctor.emit("subscribe", { doctorId: randomUUID(), scopeId: randomUUID(), epoch: "1" });
    const command = { operationId: randomUUID(), expectedRevision: initial.revision, action: "ARRIVE", appointmentId: x.arrivalIds[0] };
    await x.command("secretary", command);
    const expected = { scopeId: x.f.scopeId, epoch: "1", revision: "1" };
    assert.deepEqual(await changed, expected); assert.deepEqual(await received, expected);
    assert.equal(await x.local.prisma.localOperation.count(), 1);
    const doctorDisconnected = event(doctor, "disconnect");
    await x.local.prisma.localAccessSession.update({ where: { id: x.actors.doctor.bound.sessionId }, data: { revokedAt: new Date(x.at) } });
    await doctorDisconnected; assert.equal(doctor.connected, false);
    const secretaryDisconnected = event(secretary, "disconnect");
    x.time(x.actors.secretary.bound.expiresAt);
    await secretaryDisconnected; assert.equal(secretary.connected, false);
    assert.equal(await x.local.prisma.localOperation.count(), 1);
  } finally {
    for (const socket of sockets) socket.disconnect();
    stop?.();
    await new Promise(resolve => server.close(resolve));
    await x?.close();
  }
});
