import assert from "node:assert/strict";
import test from "node:test";
import { selectSyncCandidates, summarizeSyncRecords } from "../../client/src/offline/syncScheduler.js";

const capture = (actionId, kind, payload = {}, capturedAt = "2026-01-01T09:00:00.000Z", acknowledgement = null) => ({
  action: { actionId, kind, payload, formatVersion: 1, capturedAt }, acknowledgement,
  dependencies: [payload.historyActionId, payload.billActionId].filter(Boolean), sync: {},
});
const receipt = (actionId, state) => ({ actionId, state, terminal: ["APPLIED", "RESOLVED"].includes(state) });
const ids = (rows) => rows.map(({ actionId, operation }) => `${actionId}:${operation}`);

test("a waiting history receipt does not block a later diagnosis or unrelated registration", () => {
  const records = [
    capture("history", "queue.history", {}, "2026-01-01T09:00:00.000Z", receipt("history", "WAITING_DEPENDENCY")),
    capture("diagnosis", "diagnosis.draft", {}, "2026-01-01T09:01:00.000Z"),
    capture("registration", "patient.registration", {}, "2026-01-01T09:02:00.000Z"),
  ];
  assert.deepEqual(ids(selectSyncCandidates(records)), ["history:status", "diagnosis:submit", "registration:submit"]);
});

test("a cash observation can be durably sent after its bill is received but before the bill is applied", () => {
  const records = [
    capture("bill", "bill.draft", {}, "2026-01-01T09:00:00.000Z", receipt("bill", "WAITING_DEPENDENCY")),
    capture("cash", "cash.capture", { billActionId: "bill" }, "2026-01-01T09:01:00.000Z"),
  ];
  assert.deepEqual(ids(selectSyncCandidates(records)), ["bill:status", "cash:submit"]);
});

test("dependency scheduling is independent of insertion order and waits for a durable receipt", () => {
  const parent = capture("bill", "bill.draft", {});
  const child = capture("cash", "cash.capture", { billActionId: "bill" });
  assert.deepEqual(ids(selectSyncCandidates([child, parent])), ["bill:submit"]);
  parent.acknowledgement = receipt("bill", "RECEIVED");
  assert.deepEqual(ids(selectSyncCandidates([child, parent])), ["bill:status", "cash:submit"]);
});

test("needs-review actions are checked for an explicit server resolution but never re-submitted", () => {
  const record = capture("review", "patient.registration", {}, undefined, receipt("review", "NEEDS_REVIEW"));
  const candidates = selectSyncCandidates([record]);
  assert.deepEqual(ids(candidates), ["review:status"]);
  assert.notEqual(candidates[0].operation, "submit");
});

test("terminal receipts are not retried", () => {
  assert.deepEqual(selectSyncCandidates([capture("done", "patient.registration", {}, undefined, receipt("done", "APPLIED"))]), []);
});

test("status summary explains local actions blocked by a missing server receipt", () => {
  const summary = summarizeSyncRecords([
    capture("bill", "bill.draft"), capture("cash", "cash.capture", { billActionId: "bill" }),
  ]);
  assert.equal(summary.pending, 2);
  assert.equal(summary.waiting, 1);
  assert.deepEqual(summary.reasons, [{ kind: "waiting", code: "OFFLINE_LOCAL_DEPENDENCY", count: 1 }]);
});
