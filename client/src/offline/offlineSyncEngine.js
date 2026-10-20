import { offlineActionDigest, offlinePayloadDigest } from "./actionQueue.js";
import { acquireOfflineSyncLease, releaseOfflineSyncLease, renewOfflineSyncLease } from "./offlineSyncLease.js";
import { selectSyncCandidates, summarizeSyncRecords } from "./syncScheduler.js";
import { offlineService } from "../services/offlineService.js";

const MAX_OPERATIONS_PER_RUN = 30;
const terminalStates = new Set(["APPLIED", "RESOLVED"]);

function retryAt(attempts, now, random) {
  const base = Math.min(15 * 60_000, 5_000 * (2 ** Math.min(attempts, 8)));
  const jittered = Math.round(base * (0.8 + Math.max(0, Math.min(1, random())) * 0.4));
  return new Date(now + jittered).toISOString();
}

function errorDisposition(error) {
  const status = error?.response?.status;
  const code = error?.response?.data?.details?.code ?? error?.response?.data?.code;
  if (status === 401) return "signin";
  if (status === 403 && code === "PERSONNEL_MFA_REQUIRED") return "mfa";
  if (status === 403 || status === 409) return "attention";
  if (!status || status >= 500) return "offline";
  return "attention";
}

function assertSameOnlineOwner(session, onlineUser) {
  if (!onlineUser?.id || onlineUser.id !== session.identity.ownerUserId) {
    const error = new Error("Sign in to the original e-OPD account before syncing this device.");
    error.code = "OFFLINE_SYNC_ACCOUNT_MISMATCH";
    throw error;
  }
  if (onlineUser.role !== session.role || onlineUser.status !== "ACTIVE") {
    const error = new Error("This account's current role or access no longer matches the prepared clinic workspace. Contact hospital support; saved work remains on this device.");
    error.code = "OFFLINE_SYNC_AUTHORITY_CHANGED";
    throw error;
  }
  if (session.role !== "PATIENT" && (onlineUser.mfa?.accessBlocked !== false || onlineUser.mfa?.sessionVerified !== true)) {
    const error = new Error("Complete personnel authenticator verification before syncing saved work.");
    error.code = "OFFLINE_SYNC_MFA_REQUIRED";
    throw error;
  }
}

async function validateServerAcknowledgement(action, acknowledgement) {
  const payloadHash = await offlinePayloadDigest(action.payload);
  if (!acknowledgement || acknowledgement.actionId !== action.actionId || acknowledgement.deviceId !== action.deviceId
      || acknowledgement.grantId !== action.grantId || !["RECEIVED", "WAITING_DEPENDENCY", "NEEDS_REVIEW", "APPLIED", "RESOLVED"].includes(acknowledgement.state)
      || acknowledgement.payloadHash !== payloadHash
      || typeof acknowledgement.terminal !== "boolean" || acknowledgement.terminal !== terminalStates.has(acknowledgement.state)) {
    throw new Error("The server returned a receipt that does not match the saved action.");
  }
  return acknowledgement;
}

export async function runOfflineSync({ session, onlineUser, service = offlineService, now = () => Date.now(), random = Math.random,
  maxOperations = MAX_OPERATIONS_PER_RUN, signal }) {
  assertSameOnlineOwner(session, onlineUser);
  if (session.mode === "normal" && Date.parse(session.expiresAt) <= now()) {
    return { state: "grant-expired", records: [], counts: null, operations: 0 };
  }
  if (!["normal", "drain"].includes(session.mode)) throw new Error("This vault cannot sync from its current access mode.");
  const lease = await acquireOfflineSyncLease(session.partition, { now: now() });
  if (!lease) return { state: "another-tab-syncing", records: await session.syncRecords(), counts: null, operations: 0 };
  let operations = 0;
  let stopReason = "idle";
  try {
    while (operations < maxOperations) {
      const records = await session.syncRecords();
      const candidates = selectSyncCandidates(records, { now: now(), limit: Math.min(10, maxOperations - operations) });
      if (!candidates.length) break;
      let progressed = false;
      for (const candidate of candidates) {
        if (signal?.aborted) { stopReason = "paused"; break; }
        if (operations >= maxOperations) break;
        if (!await renewOfflineSyncLease(lease, { now: now() })) { stopReason = "another-tab-syncing"; break; }
        const record = candidate.record;
        const attempts = Number.isInteger(record.sync?.attempts) ? record.sync.attempts : 0;
        try {
          let acknowledgement;
          if (candidate.operation === "status") {
            try {
              acknowledgement = await service.actionStatus(record.action.deviceId, record.action.actionId, { signal });
              acknowledgement = await validateServerAcknowledgement(record.action, acknowledgement);
              operations += 1;
              await session.saveSyncProgress(record.action.actionId, {
                acknowledgement, attempts: attempts + 1, lastCheckedAt: new Date(now()).toISOString(),
                nextAttemptAt: retryAt(attempts + 1, now(), random), lastErrorCode: null,
              });
              progressed = true;
            } catch (statusError) {
              if (statusError?.response?.status !== 404) throw statusError;
              // A stale local receipt is reconciled by the original idempotent
              // POST; the action id and content never change.
              acknowledgement = null;
            }
            if (acknowledgement && !["RECEIVED", "WAITING_DEPENDENCY"].includes(acknowledgement.state)) continue;
            if (operations >= maxOperations) continue;
          }
          if (!acknowledgement || ["RECEIVED", "WAITING_DEPENDENCY"].includes(acknowledgement.state)) {
            const digest = await offlineActionDigest(record.action);
            if (record.sync?.contentDigest && record.sync.contentDigest !== digest) throw new Error("A saved action failed its integrity check.");
            const signature = await session.sign({ purpose: "eopd:offline:action", action: record.action });
            const received = await service.receiveAction({ ...record.action, grant: session.signedGrant, signature }, { signal });
            acknowledgement = await validateServerAcknowledgement(record.action, received);
            operations += 1;
            await session.saveSyncProgress(record.action.actionId, {
              acknowledgement, attempts: attempts + 1, lastAttemptAt: new Date(now()).toISOString(),
              nextAttemptAt: terminalStates.has(acknowledgement.state) ? null : retryAt(attempts + 1, now(), random),
              lastErrorCode: null,
            });
            progressed = true;
          }
        } catch (error) {
          stopReason = errorDisposition(error);
          const nextAttempts = attempts + 1;
          try {
            await session.saveSyncProgress(record.action.actionId, {
              attempts: nextAttempts, lastAttemptAt: new Date(now()).toISOString(),
              nextAttemptAt: retryAt(nextAttempts, now(), random),
              lastErrorCode: typeof error?.response?.data?.details?.code === "string"
                ? error.response.data.details.code.slice(0, 80) : error.code?.slice(0, 80) ?? null,
            });
          } catch {
            // Acknowledgement storage failure never clears the source capture.
            // The same stable identity is sent again after restart.
          }
          if (["signin", "mfa", "attention", "offline"].includes(stopReason)) break;
        }
      }
      if (["signin", "mfa", "attention", "offline", "another-tab-syncing", "paused"].includes(stopReason) || !progressed) break;
    }
    const records = await session.syncRecords();
    const counts = summarizeSyncRecords(records);
    const state = stopReason === "idle" && counts.pending === 0 ? "synced"
      : stopReason === "idle" ? "pending" : stopReason;
    return { state, records, counts, operations };
  } finally {
    await releaseOfflineSyncLease(lease).catch(() => {});
  }
}
