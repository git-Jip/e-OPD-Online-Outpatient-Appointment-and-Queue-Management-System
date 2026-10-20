import { vaultTransaction } from "../vaultDatabase.js";

const ttlMs = 30_000;
const keyFor = (session) => `offline-queue-writer:${session.partition}:${session.claimId}`;
const heldLocks = new Map();

async function holdBrowserLock(key, owner) {
  if (!navigator.locks?.request) return { acquired: true, usesWebLock: false };
  let offered;
  let release;
  const result = new Promise((resolve) => { offered = resolve; });
  const hold = new Promise((resolve) => { release = resolve; });
  const request = navigator.locks.request(key, { mode: "exclusive", ifAvailable: true }, async (lock) => {
    offered(Boolean(lock));
    if (lock) await hold;
  });
  request.catch(() => { offered(false); heldLocks.delete(owner); });
  if (!await result) { release(); await request.catch(() => {}); return { acquired: false, usesWebLock: true }; }
  heldLocks.set(owner, { key, release });
  return { acquired: true, usesWebLock: true };
}

function releaseBrowserLock(owner) {
  heldLocks.get(owner)?.release();
  heldLocks.delete(owner);
}

export async function acquireQueueWriter(session, { now = Date.now(), owner = crypto.randomUUID() } = {}) {
  await session.checkAccess();
  if (session.role !== "DOCTOR_SECRETARY" || !session.claimId || !Number.isFinite(now) || !owner) {
    throw new Error("A prepared secretary queue claim is required for local edits.");
  }
  const key = keyFor(session);
  const browserLock = await holdBrowserLock(key, owner);
  if (!browserLock.acquired) return null;
  try {
    const acquired = await vaultTransaction(["probes"], "readwrite", ({ probes }, result) => {
      const request = probes.get(key);
      request.onsuccess = () => {
        if (request.result?.expiresAt > now && !(browserLock.usesWebLock && request.result.usesWebLock)) {
          result.value = false; return;
        }
        probes.put({ key, owner, expiresAt: now + ttlMs, usesWebLock: browserLock.usesWebLock });
        result.value = true;
      };
    });
    if (!acquired) { releaseBrowserLock(owner); return null; }
    return { key, owner, partition: session.partition, claimId: session.claimId,
      usesWebLock: browserLock.usesWebLock };
  } catch (error) { releaseBrowserLock(owner); throw error; }
}

export async function renewQueueWriter(writer, { now = Date.now() } = {}) {
  if (!writer?.key || !writer.owner || !Number.isFinite(now)
      || (writer.usesWebLock && !heldLocks.has(writer.owner))) return false;
  return vaultTransaction(["probes"], "readwrite", ({ probes }, result) => {
    const request = probes.get(writer.key);
    request.onsuccess = () => {
      if (request.result?.owner !== writer.owner || request.result.expiresAt <= now) { result.value = false; return; }
      probes.put({ key: writer.key, owner: writer.owner, expiresAt: now + ttlMs,
        usesWebLock: writer.usesWebLock === true });
      result.value = true;
    };
  });
}

export async function releaseQueueWriter(writer) {
  if (!writer?.key || !writer.owner) return;
  try {
    await vaultTransaction(["probes"], "readwrite", ({ probes }) => {
      const request = probes.get(writer.key);
      request.onsuccess = () => { if (request.result?.owner === writer.owner) probes.delete(writer.key); };
    });
  } finally { releaseBrowserLock(writer.owner); }
}
