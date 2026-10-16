import assert from "node:assert/strict";
import {
  QUEUE_LANES,
  orderQueueBoard,
  queueLaneOf,
} from "../../src/services/queueOrderService.js";

/* Entry builder. Defaults to a waiting by-schedule patient, because that is the
 * lane the interleaving rule applies to. */
function entry(queueNumber, options = {}) {
  const {
    status = "WAITING",
    priority = null,
    lane = QUEUE_LANES.SCHEDULE,
    startTime = "08:00",
    source = "ONLINE",
  } = options;

  return {
    id: `q${queueNumber}`,
    queueNumber,
    status,
    priorityRequest: priority ? { status: priority } : null,
    appointment: { startTime, source, bookingPath: lane },
  };
}

const numbersOf = (entries) => entries.map((item) => item.queueNumber);
const approved = { priority: "APPROVED" };
const booked = (startTime) => ({
  lane: QUEUE_LANES.APPOINTMENT,
  startTime,
});

// -- lane derivation -------------------------------------------------------

assert.equal(
  queueLaneOf({ source: "ONLINE", bookingPath: "SCHEDULE" }),
  QUEUE_LANES.SCHEDULE,
);
assert.equal(
  queueLaneOf({ source: "ONLINE", bookingPath: "APPOINTMENT" }),
  QUEUE_LANES.APPOINTMENT,
);
// A counter walk-in carries the APPOINTMENT schema default but is first-come.
assert.equal(
  queueLaneOf({ source: "WALK_IN", bookingPath: "APPOINTMENT" }),
  QUEUE_LANES.SCHEDULE,
);
// Queue.appointmentId is nullable.
assert.equal(queueLaneOf(null), QUEUE_LANES.SCHEDULE);

// -- the worked example ----------------------------------------------------

// Four regular patients and two approved priority claims must read
// 1, 2, p1, 3, 4, p2 -- priority takes every third slot, not the whole front.
assert.deepEqual(
  numbersOf(
    orderQueueBoard([
      entry(1),
      entry(2),
      entry(3),
      entry(4),
      entry(5, approved),
      entry(6, approved),
    ]),
  ),
  [1, 2, 5, 3, 4, 6],
);

// Board positions are global and start at 1.
assert.deepEqual(
  orderQueueBoard([entry(1), entry(2), entry(3, approved)]).map(
    (item) => item.boardPosition,
  ),
  [1, 2, 3],
);

// -- interleaving edge cases -----------------------------------------------

// Priority runs out before a third slot: the slot falls through to a regular.
assert.deepEqual(
  numbersOf(orderQueueBoard([entry(1), entry(2), entry(3), entry(4)])),
  [1, 2, 3, 4],
);

// Regulars run out: the remaining priority entries follow in order, no gaps.
assert.deepEqual(
  numbersOf(
    orderQueueBoard([
      entry(1),
      entry(2, approved),
      entry(3, approved),
      entry(4, approved),
    ]),
  ),
  [1, 2, 3, 4],
);

// A lane of nothing but priority claims degrades to queue-number order.
assert.deepEqual(
  numbersOf(
    orderQueueBoard([entry(1, approved), entry(2, approved), entry(3, approved)]),
  ),
  [1, 2, 3],
);

assert.deepEqual(orderQueueBoard([]), []);

// Pending and rejected claims must not reorder anything.
assert.deepEqual(
  numbersOf(
    orderQueueBoard([
      entry(1),
      entry(2),
      entry(3, { priority: "PENDING" }),
      entry(4, { priority: "REJECTED" }),
    ]),
  ),
  [1, 2, 3, 4],
);

// An approved claim that is still waiting behind others is promoted by slot,
// not by arrival: number 6 reaches position 3 ahead of 3, 4 and 5.
assert.deepEqual(
  numbersOf(
    orderQueueBoard([
      entry(1),
      entry(2),
      entry(3),
      entry(4),
      entry(5),
      entry(6, approved),
    ]),
  ),
  [1, 2, 6, 3, 4, 5],
);

// -- status partitioning ---------------------------------------------------

// Serving and called stay ahead of every waiting entry, including an approved
// priority one, and serving outranks called. Number 1 was already ahead of
// number 4 before the claim, and a claim never costs a patient their place, so
// it keeps that order.
assert.deepEqual(
  numbersOf(
    orderQueueBoard([
      entry(1, approved),
      entry(2, { status: "CALLED" }),
      entry(3, { status: "SERVING" }),
      entry(4),
    ]),
  ),
  [3, 2, 1, 4],
);

/* The edge of this rule: in a short line a verified priority patient is not
 * pulled forward, because the first priority slot is position 3 and there is
 * no such slot yet. Regular patients stop being starved, and the claim still
 * costs its holder nothing -- they keep the place they arrived in. */
assert.deepEqual(
  numbersOf(orderQueueBoard([entry(1), entry(2), entry(3, approved)])),
  [1, 2, 3],
);
assert.deepEqual(
  numbersOf(orderQueueBoard([entry(1), entry(2, approved)])),
  [1, 2],
);

/* The case the counter reported: the first patient of the morning presents a
 * PWD ID. The interleave reserves slot 3 for priority, which used to push this
 * patient from first place to third. A claim only ever moves a patient up. */
assert.deepEqual(
  numbersOf(orderQueueBoard([entry(1, approved), entry(2), entry(3)])),
  [1, 2, 3],
);
assert.deepEqual(
  numbersOf(
    orderQueueBoard([entry(1, approved), entry(2), entry(3), entry(4, approved)]),
  ),
  [1, 2, 4, 3],
);

// Finished entries sit at the end and carry no position.
const withFinished = orderQueueBoard([
  entry(1, { status: "COMPLETED" }),
  entry(2),
  entry(3, { status: "SKIPPED" }),
  entry(4, { status: "CANCELLED" }),
]);
assert.deepEqual(numbersOf(withFinished), [2, 1, 3, 4]);
assert.deepEqual(
  withFinished.map((item) => item.boardPosition),
  [1, null, null, null],
);

// -- lanes -----------------------------------------------------------------

// The appointment lane keeps booked-time order and is never interleaved: an
// approved claim there does not move anyone.
assert.deepEqual(
  numbersOf(
    orderQueueBoard([
      entry(1, { ...booked("11:00"), priority: "APPROVED" }),
      entry(2, booked("09:00")),
      entry(3, booked("10:00")),
    ]),
  ),
  [2, 3, 1],
);

// Booked patients hold their time; schedule patients fill around them.
assert.deepEqual(
  numbersOf(
    orderQueueBoard([
      entry(1, { startTime: "08:00" }),
      entry(2, { startTime: "08:00" }),
      entry(3, booked("09:00")),
      entry(4, { startTime: "10:00" }),
    ]),
  ),
  [1, 2, 3, 4],
);

// On an equal start time the booked patient goes first.
assert.deepEqual(
  numbersOf(
    orderQueueBoard([entry(1, { startTime: "09:00" }), entry(2, booked("09:00"))]),
  ),
  [2, 1],
);

// Each entry reports the lane it was ordered in.
assert.deepEqual(
  orderQueueBoard([
    entry(1, booked("09:00")),
    entry(2),
    entry(3, { source: "WALK_IN", lane: QUEUE_LANES.APPOINTMENT }),
  ]).map((item) => [item.queueNumber, item.lane]),
  [
    [2, QUEUE_LANES.SCHEDULE],
    [3, QUEUE_LANES.SCHEDULE],
    [1, QUEUE_LANES.APPOINTMENT],
  ],
);

// The interleave runs inside the schedule lane only, and the merged result
// still respects booked times around it.
assert.deepEqual(
  numbersOf(
    orderQueueBoard([
      entry(1, { startTime: "08:00" }),
      entry(2, { startTime: "08:00" }),
      entry(3, { startTime: "08:00" }),
      entry(4, { startTime: "08:00", priority: "APPROVED" }),
      entry(5, booked("08:30")),
    ]),
  ),
  [1, 2, 4, 3, 5],
);

console.log("Queue lane derivation, priority interleaving, and board order are correct.");
