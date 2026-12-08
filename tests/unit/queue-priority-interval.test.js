import assert from "node:assert/strict";
import { test } from "node:test";
import { orderQueueBoard, placeApprovedPriority, priorityIntervalOf, rebalanceWaitingPriority } from "../../shared/queueOrder.js";

const rows = () => Array.from({ length: 9 }, (_, index) => ({
  id: `q${index + 1}`, queueNumber: index + 1, status: "WAITING",
  appointment: { bookingPath: "SCHEDULE", startTime: "08:00" },
  priorityRequest: [3, 5, 8].includes(index + 1) ? { status: "APPROVED" } : null,
}));
const numbers = entries => entries.map(entry => entry.queueNumber);

test("priority intervals accept whole numbers 2–100 and retain the legacy default", () => {
  for (const value of [2, 3, 4, 5, 100]) assert.equal(priorityIntervalOf(value), value);
  for (const value of [undefined, null, "4", 1, 101, 2.5, NaN]) assert.equal(priorityIntervalOf(value), 3);
});

test("explicit policy changes rebalance waiting patients with stable group order and existing turns", () => {
  const expected = new Map([
    [2, [3, 1, 5, 2, 8, 4, 6, 7, 9]],
    [3, [1, 3, 2, 4, 5, 6, 7, 8, 9]],
    [4, [1, 2, 3, 4, 6, 7, 5, 9, 8]],
    [5, [1, 2, 4, 3, 6, 7, 9, 5, 8]],
  ]);
  for (const [priorityInterval, result] of expected) {
    const original = rows();
    const session = { priorityInterval, regularCallsSincePriority: 1, scheduleQueueOrder: original.map(row => row.id) };
    const ordered = rebalanceWaitingPriority(original, session);
    assert.deepEqual(numbers(ordered), result);
    assert.deepEqual(numbers(original), [1, 2, 3, 4, 5, 6, 7, 8, 9], "Input must not be mutated.");
    assert.deepEqual(numbers(orderQueueBoard(original, { ...session, scheduleQueueOrder: ordered.map(row => row.id) })), result);
  }
});

test("rebalancing excludes active patients, booked appointments and finished entries", () => {
  const extra = ["SERVING", "CALLED", "COMPLETED", "SKIPPED"].map((status, index) => ({
    ...rows()[0], id: `active${index}`, queueNumber: 10 + index, status,
  }));
  const booked = { ...rows()[0], id: "booked", queueNumber: 14, appointment: { bookingPath: "APPOINTMENT", startTime: "23:00" } };
  const entries = [...rows(), ...extra, booked];
  const ordered = rebalanceWaitingPriority(entries, { priorityInterval: 2 });
  assert.deepEqual(numbers(ordered), [1, 3, 2, 5, 4, 8, 6, 7, 9]);
  const board = orderQueueBoard(entries, { scheduleQueueOrder: ordered.map(row => row.id) });
  assert.deepEqual(numbers(board.slice(0, 2)), [10, 11]);
  assert.equal(board.find(entry => entry.id === "booked").appointment.startTime, "23:00");
});

test("approvals use the saved interval without moving an earlier patient backward", () => {
  for (const priorityInterval of [2, 3, 4, 5]) {
    const entries = rows().map(row => ({ ...row, priorityRequest: row.id === "q8" ? { status: "APPROVED" } : null }));
    const ordered = placeApprovedPriority(entries, "q8", { priorityInterval });
    assert.equal(ordered[priorityInterval - 1].id, "q8");
    const early = entries.map(row => ({ ...row, priorityRequest: row.id === "q1" ? { status: "APPROVED" } : null }));
    assert.equal(placeApprovedPriority(early, "q1", { priorityInterval })[0].id, "q1");
  }
});

test("empty and scarce lanes remain finite and keep every waiting patient exactly once", () => {
  assert.deepEqual(rebalanceWaitingPriority([], { priorityInterval: 2 }), []);
  const priorityOnly = rows().filter(row => row.priorityRequest);
  assert.deepEqual(numbers(rebalanceWaitingPriority(priorityOnly, { priorityInterval: 100 })), [3, 5, 8]);
  const regularOnly = rows().filter(row => !row.priorityRequest);
  assert.deepEqual(numbers(rebalanceWaitingPriority(regularOnly, { priorityInterval: 2 })), [1, 2, 4, 6, 7, 9]);
});
