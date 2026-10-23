import { createPublicKey } from "node:crypto";
import { createLocalClient } from "../../../src/lan/client.js";
import { createLocalAccess } from "../../../src/lan/security/access.js";
import { createSnapshotStore } from "../../../src/lan/preparation/store.js";
import { createLocalTakeover } from "../../../src/lan/authority/takeover.js";
import { createLocalQueue } from "../../../src/lan/queue/service.js";

// A disposable worker, deliberately terminated without a graceful DB shutdown.
// Credentials and encryption keys travel over IPC, never argv or ordinary logs.
process.once("message", async input => {
  try {
    const url = new URL(input.url);
    if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname) || !/^\/eopd_lan_test_[a-f0-9]{32}$/.test(url.pathname)) {
      throw new Error("Qualification worker requires an owned loopback test database.");
    }
    const database = createLocalClient(input.url), clock = { now: () => ({ earliest: input.at, latest: input.at }) };
    const cloudKeys = new Map(input.cloudKeys.map(([id, key]) => [id, { ...key, publicKey: createPublicKey(key.publicKey) }]));
    const storage = { activeKeyId: input.activeKeyId, keys: new Map(input.storageKeys.map(([id, value]) => [id, Buffer.from(value, "base64")])) };
    const options = { database, identity: input.identity, cloudKeys, storage, clock, bootId: input.bootId, coverageHash: input.coverageHash, isAlive: () => true };
    const access = createLocalAccess(options), store = createSnapshotStore({ ...options, clinicalEnabled: true });
    const queue = createLocalQueue({ ...options, access, store, takeover: createLocalTakeover({ ...options, store }) });
    await queue.command(input.proof, input.command);
    process.send({ state: "COMMITTED" });
    setInterval(() => {}, 1000); // Parent kills the process before any graceful close.
  } catch (error) {
    process.send({ state: "FAILED", message: error.message }, () => process.exit(1));
  }
});
