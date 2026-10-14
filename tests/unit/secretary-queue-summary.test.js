import assert from "node:assert/strict";
import test from "node:test";
import { summarizeSecretaryQueue } from "../../client/src/utils/secretaryQueueSummary.js";

function appointment(queueNumber, boardPosition, status = "WAITING") {
  return {
    patient: { name: `Demo ${queueNumber}` },
    queue: { queueNumber, boardPosition, status },
  };
}

test("dashboard next-up follows board position rather than appointment response order", () => {
  const response = [appointment(2, 2), appointment(1, 1), appointment(3, 3)];
  const summary = summarizeSecretaryQueue(response);

  assert.deepEqual(summary.queued.map((item) => item.queue.queueNumber), [1, 2, 3]);
  assert.equal(summary.nextWaiting.queue.queueNumber, 1);
  assert.deepEqual(response.map((item) => item.queue.queueNumber), [2, 1, 3]);
});

test("serving entry remains available ahead of the next waiting entry", () => {
  const summary = summarizeSecretaryQueue([
    appointment(3, 3),
    appointment(1, 1, "SERVING"),
    appointment(2, 2),
  ]);

  assert.equal(summary.serving.queue.queueNumber, 1);
  assert.equal(summary.nextWaiting.queue.queueNumber, 2);
});

test("finished entries without a position follow active board entries", () => {
  const summary = summarizeSecretaryQueue([
    appointment(1, null, "SKIPPED"),
    appointment(3, 2),
    appointment(2, 1),
    { patient: { name: "Future visit" }, queue: null },
  ]);

  assert.deepEqual(summary.queued.map((item) => item.queue.queueNumber), [2, 3, 1]);
  assert.equal(summary.nextWaiting.queue.queueNumber, 2);
});
