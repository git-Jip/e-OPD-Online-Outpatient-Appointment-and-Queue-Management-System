import { offlineActionDependencies } from "./actionQueue.js";

const receiptReadyStates = new Set(["RECEIVED", "WAITING_DEPENDENCY", "APPLIED", "RESOLVED"]);
const terminalStates = new Set(["APPLIED", "RESOLVED"]);

function due(record, now) {
  const next = Date.parse(record.sync?.nextAttemptAt ?? "");
  return !Number.isFinite(next) || next <= now;
}

function compareRecords(left, right) {
  const leftTime = Date.parse(left.action?.capturedAt ?? "") || 0;
  const rightTime = Date.parse(right.action?.capturedAt ?? "") || 0;
  return leftTime - rightTime || String(left.action?.actionId).localeCompare(String(right.action?.actionId));
}

// Select independent ready work even when an earlier receipt is waiting on a
// server dependency. A dependency needs a durable receipt, not application;
// this lets linked cash facts reach the server while their bill is pending.
export function selectSyncCandidates(records, { now = Date.now(), limit = 20 } = {}) {
  const byId = new Map(records.map((record) => [record.action?.actionId, record]));
  const candidates = [];
  for (const record of records) {
    const { action, acknowledgement } = record;
    if (!action || action.formatVersion !== 1 || !due(record, now)) continue;
    if (acknowledgement) {
      if (terminalStates.has(acknowledgement.state)) continue;
      if (!["RECEIVED", "WAITING_DEPENDENCY", "NEEDS_REVIEW"].includes(acknowledgement.state)) continue;
      candidates.push({ actionId: action.actionId, operation: "status", record });
      continue;
    }
    const dependencies = record.dependencies ?? offlineActionDependencies(action);
    const ready = dependencies.every((id) => {
      const dependency = byId.get(id);
      return Boolean(dependency?.acknowledgement && receiptReadyStates.has(dependency.acknowledgement.state));
    });
    if (ready) candidates.push({ actionId: action.actionId, operation: "submit", record });
  }
  return candidates.sort((left, right) => compareRecords(left.record, right.record)).slice(0, limit);
}

export function summarizeSyncRecords(records) {
  const counts = { pending: 0, syncing: 0, synced: 0, needsAttention: 0, waiting: 0, serverReceived: 0, reasons: [] };
  const reasons = new Map();
  const byId = new Map(records.map((record) => [record.action?.actionId, record]));
  for (const record of records) {
    const state = record.acknowledgement?.state ?? record.sync?.state ?? "LOCAL";
    if (terminalStates.has(state)) counts.synced += 1;
    else if (state === "NEEDS_REVIEW") { counts.needsAttention += 1; counts.pending += 1;
      counts.serverReceived += 1;
      const code = record.acknowledgement?.reasonCode ?? "OFFLINE_REVIEW_REQUIRED";
      const key = `attention:${code}`;
      reasons.set(key, { kind: "attention", code, count: (reasons.get(key)?.count ?? 0) + 1 });
    }
    else {
      counts.pending += 1;
      if (["RECEIVED", "WAITING_DEPENDENCY"].includes(state)) {
        counts.waiting += 1;
        counts.serverReceived += 1;
        const code = record.acknowledgement?.reasonCode ?? "OFFLINE_APPLICATION_PENDING";
        const key = `waiting:${code}`;
        reasons.set(key, { kind: "waiting", code, count: (reasons.get(key)?.count ?? 0) + 1 });
      } else if (state === "LOCAL") {
        const dependencies = record.dependencies ?? offlineActionDependencies(record.action);
        const blocked = dependencies.some((id) => {
          const dependency = byId.get(id);
          return !dependency?.acknowledgement || dependency.acknowledgement.state === "NEEDS_REVIEW";
        });
        if (blocked) {
          counts.waiting += 1;
          const key = "waiting:OFFLINE_LOCAL_DEPENDENCY";
          reasons.set(key, { kind: "waiting", code: "OFFLINE_LOCAL_DEPENDENCY", count: (reasons.get(key)?.count ?? 0) + 1 });
        }
      }
    }
  }
  counts.reasons = [...reasons.values()];
  return counts;
}
