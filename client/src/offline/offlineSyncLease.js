import { vaultTransaction } from "./vaultDatabase.js";

const leaseKey = (partition) => `offline-sync-lease:${partition}`;
const LEASE_TTL_MS = 120_000;

export async function acquireOfflineSyncLease(partition, { now = Date.now(), owner = crypto.randomUUID() } = {}) {
  if (typeof partition !== "string" || !partition || !Number.isFinite(now)) throw new Error("Invalid offline sync lease.");
  const key = leaseKey(partition);
  const acquired = await vaultTransaction(["probes"], "readwrite", ({ probes }, result) => {
    const request = probes.get(key);
    request.onsuccess = () => {
      if (request.result && request.result.expiresAt > now) { result.value = false; return; }
      probes.put({ key, owner, expiresAt: now + LEASE_TTL_MS });
      result.value = true;
    };
  });
  return acquired ? { key, owner, partition } : null;
}

export async function renewOfflineSyncLease(lease, { now = Date.now() } = {}) {
  if (!lease?.key || !lease.owner || !Number.isFinite(now)) return false;
  return vaultTransaction(["probes"], "readwrite", ({ probes }, result) => {
    const request = probes.get(lease.key);
    request.onsuccess = () => {
      if (request.result?.owner !== lease.owner) { result.value = false; return; }
      probes.put({ key: lease.key, owner: lease.owner, expiresAt: now + LEASE_TTL_MS });
      result.value = true;
    };
  });
}

export async function releaseOfflineSyncLease(lease) {
  if (!lease?.key || !lease.owner) return;
  await vaultTransaction(["probes"], "readwrite", ({ probes }) => {
    const request = probes.get(lease.key);
    request.onsuccess = () => { if (request.result?.owner === lease.owner) probes.delete(lease.key); };
  });
}
