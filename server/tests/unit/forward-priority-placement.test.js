import assert from "node:assert/strict";
import { orderQueueBoard, placeApprovedPriority } from "../../src/services/queueOrderService.js";

const entry = number => ({
  id: `q${number}`, queueNumber: number, status: "WAITING",
  appointment: { bookingPath: "SCHEDULE", startTime: "08:00" },
  priorityRequest: null,
});
const numbers = rows => rows.map(row => row.queueNumber);
const initial = () => Array.from({ length: 8 }, (_, index) => entry(index + 1));
function approve(rows, number, regularCallsSincePriority = 0) {
  const updated = rows.map(row => row.queueNumber === number ? { ...row, priorityRequest: { status: "APPROVED" } } : row);
  return placeApprovedPriority(updated, `q${number}`, { regularCallsSincePriority });
}

let rows = initial();
rows = approve(rows, 2);
assert.deepEqual(numbers(rows), [1, 2, 3, 4, 5, 6, 7, 8]);
rows = approve(rows, 3);
assert.deepEqual(numbers(rows), [1, 2, 3, 4, 5, 6, 7, 8]);
rows = approve(rows, 8);
assert.deepEqual(numbers(rows), [1, 2, 3, 4, 5, 8, 6, 7]);
for (let refresh = 0; refresh < 5; refresh++) {
  assert.deepEqual(numbers(orderQueueBoard([...rows].reverse(), { scheduleQueueOrder: rows.map(row => row.id) })), [1, 2, 3, 4, 5, 8, 6, 7]);
}
// Later arrivals always append, even when all earlier patients are priority.
assert.deepEqual(numbers(orderQueueBoard([...rows, entry(9)], { scheduleQueueOrder: rows.map(row => row.id) })), [1, 2, 3, 4, 5, 8, 6, 7, 9]);
assert.deepEqual(numbers(approve(initial(), 8)), [1, 2, 8, 3, 4, 5, 6, 7]);
assert.deepEqual(numbers(approve(initial(), 1)), [1, 2, 3, 4, 5, 6, 7, 8]);
assert.deepEqual(numbers(approve(approve(initial(), 1), 8)), [1, 2, 3, 8, 4, 5, 6, 7]);
assert.deepEqual(numbers(approve(initial(), 8, 1)), [1, 8, 2, 3, 4, 5, 6, 7]);
assert.deepEqual(numbers(approve(initial(), 8, 2)), [8, 1, 2, 3, 4, 5, 6, 7]);

// Check varied approval sequences for this line: its patient never moves
// backward, other patients keep relative order, earlier priorities stay put.
for (const sequence of [[8, 2, 3], [3, 8, 2], [2, 8, 3], [1, 2, 3, 4, 5, 6, 7, 8], [8, 7, 6, 5, 4, 3, 2, 1]]) {
  let current = initial();
  for (const number of sequence) {
    const next = approve(current, number);
    assert.ok(numbers(next).indexOf(number) <= numbers(current).indexOf(number));
    assert.deepEqual(numbers(next).filter(value => value !== number), numbers(current).filter(value => value !== number));
    for (const row of current.filter(row => row.priorityRequest?.status === "APPROVED")) {
      assert.equal(numbers(next).indexOf(row.queueNumber), numbers(current).indexOf(row.queueNumber));
    }
    current = next;
  }
}

// Late approval does not interrupt an active call; rejected/pending claims
// and booked appointments do not acquire schedule priority placement.
for (const status of ["CALLED", "SERVING", "SKIPPED", "COMPLETED", "CANCELLED"]) {
  const current = initial().map(row => row.queueNumber === 8 ? { ...row, status, priorityRequest: { status: "APPROVED" } } : row);
  assert.deepEqual(numbers(placeApprovedPriority(current, "q8")), numbers(current));
}
for (const status of ["PENDING", "REJECTED"]) {
  const current = initial().map(row => row.queueNumber === 8 ? { ...row, priorityRequest: { status } } : row);
  assert.deepEqual(numbers(placeApprovedPriority(current, "q8")), numbers(current));
}
const booked = initial().map(row => row.queueNumber === 8 ? { ...row, appointment: { ...row.appointment, bookingPath: "APPOINTMENT" }, priorityRequest: { status: "APPROVED" } } : row);
assert.deepEqual(numbers(placeApprovedPriority(booked, "q8")), numbers(booked));
console.log("Forward-only priority approval, early anchors, stable refreshes, arrivals and approval sequences passed.");
