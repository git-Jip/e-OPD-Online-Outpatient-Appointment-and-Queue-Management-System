import assert from "node:assert/strict";
import { QUEUE_LANES, orderQueueBoard, queueLaneOf } from "../../src/services/queueOrderService.js";

function entry(queueNumber, options = {}) {
  const { status = "WAITING", priority = null, lane = QUEUE_LANES.SCHEDULE, startTime = "08:00", source = "ONLINE" } = options;
  return {
    id: "q" + queueNumber, queueNumber, status,
    priorityRequest: priority ? { status: priority } : null,
    appointment: { startTime, source, bookingPath: lane },
  };
}
const numbersOf = rows => rows.map(row => row.queueNumber);
const booked = startTime => ({ lane: QUEUE_LANES.APPOINTMENT, startTime });
for (const source of ["ONLINE", "WALK_IN"]) {
  for (const bookingPath of ["SCHEDULE", "APPOINTMENT"]) {
    assert.equal(queueLaneOf({ source, bookingPath }), bookingPath);
  }
}
assert.equal(queueLaneOf(null), "SCHEDULE");
assert.deepEqual(orderQueueBoard([]), []);

// Reads consume the saved order. They never reapply approval or restart a
// rotation, including when callers request only the remaining active entries.
const saved = { scheduleQueueOrder: ["q1", "q2", "q5", "q3", "q4", "q6"] };
const rows = [entry(1), entry(2), entry(3), entry(4), entry(5, { priority: "APPROVED" }), entry(6, { priority: "APPROVED" })];
assert.deepEqual(numbersOf(orderQueueBoard([...rows].reverse(), saved)), [1, 2, 5, 3, 4, 6]);
assert.deepEqual(numbersOf(orderQueueBoard(rows.slice(1), saved)), [2, 5, 3, 4, 6]);
assert.deepEqual(numbersOf(orderQueueBoard(rows.slice(2), saved)), [5, 3, 4, 6]);
assert.deepEqual(orderQueueBoard(rows, saved).map(row => row.boardPosition), [1, 2, 3, 4, 5, 6]);
assert.deepEqual(numbersOf(orderQueueBoard([...rows, entry(7)], saved)), [1, 2, 5, 3, 4, 6, 7]);

// Missing legacy IDs safely append by issue number. A normal registration
// keeps its place behind existing patients, regardless of clinic start times.
assert.deepEqual(numbersOf(orderQueueBoard([entry(3, { startTime: "07:00" }), entry(1, { startTime: "10:00" }), entry(2)], { scheduleQueueOrder: ["q1", "q2", "missing"] })), [1, 2, 3]);
assert.deepEqual(numbersOf(orderQueueBoard([entry(2), entry(1)])), [1, 2]);
assert.deepEqual(numbersOf(orderQueueBoard([entry(2, { priority: "PENDING" }), entry(1, { priority: "REJECTED" })])), [1, 2]);

// Serving and called patients stay pinned; finished entries have no position.
const withStatuses = orderQueueBoard([
  entry(1, { status: "COMPLETED" }), entry(2), entry(3, { status: "SKIPPED" }),
  entry(4, { status: "CANCELLED" }), entry(5, { status: "CALLED" }), entry(6, { status: "SERVING" }),
]);
assert.deepEqual(numbersOf(withStatuses), [6, 5, 2, 1, 3, 4]);
assert.deepEqual(withStatuses.map(row => row.boardPosition), [1, 2, 3, null, null, null]);

// Appointments retain booked-time order, regardless of approved priority.
assert.deepEqual(numbersOf(orderQueueBoard([
  entry(1, { ...booked("11:00"), priority: "APPROVED" }), entry(2, booked("09:00")), entry(3, booked("10:00")),
])), [2, 3, 1]);
assert.deepEqual(numbersOf(orderQueueBoard([
  entry(1, { startTime: "08:00" }), entry(2, { startTime: "08:00" }), entry(3, booked("09:00")), entry(4, { startTime: "10:00" }),
])), [1, 2, 3, 4]);
assert.deepEqual(numbersOf(orderQueueBoard([entry(1, { startTime: "09:00" }), entry(2, booked("09:00"))])), [2, 1]);
assert.deepEqual(orderQueueBoard([entry(1, booked("09:00")), entry(2), entry(3, { source: "WALK_IN" })]).map(row => [row.queueNumber, row.lane]), [[2, "SCHEDULE"], [3, "SCHEDULE"], [1, "APPOINTMENT"]]);
console.log("Saved queue order, stable reads, status partitioning and appointment lanes passed.");
