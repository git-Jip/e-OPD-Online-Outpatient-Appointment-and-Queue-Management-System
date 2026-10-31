// Shared queue policy for every online board, people-ahead count and SMS alert.
import { QUEUE_LANES, orderQueueBoard, placeApprovedPriority, queueLaneOf } from "../../../shared/queueOrder.js";
export { QUEUE_LANES, queueLaneOf, orderQueueBoard, placeApprovedPriority } from "../../../shared/queueOrder.js";

// Claim approval and placement commit together. Session writes serialize this
// against arrivals and calls; a serializable conflict retries from fresh order.
export async function saveApprovedPriorityPlacement(transaction, queue) {
  if (!queue || queue.status !== "WAITING" || queueLaneOf(queue.appointment) !== QUEUE_LANES.SCHEDULE) return;
  const session = await transaction.queueSession.findUniqueOrThrow({ where: { id: queue.queueSessionId } });
  const entries = await transaction.queue.findMany({
    where: { queueSessionId: queue.queueSessionId, status: "WAITING" },
    include: { appointment: true, priorityRequest: true },
  });
  const waiting = orderQueueBoard(entries, session).filter(entry => entry.lane === QUEUE_LANES.SCHEDULE);
  const ordered = placeApprovedPriority(waiting, queue.id, session);
  await transaction.queueSession.update({
    where: { id: session.id },
    data: { scheduleQueueOrder: ordered.map(entry => entry.id) },
  });
}

// Invoked inside the successful call transaction, after the queue status update
// has locked the row against concurrent calls and priority review. Serving,
// completion, skipping and refreshes do not consume the same turn again.
export async function priorityRotationForCall(transaction, queue) {
  if (queueLaneOf(queue.appointment) !== QUEUE_LANES.SCHEDULE) return {};
  const claim = await transaction.priorityRequest.findUnique({
    where: { queueEntryId: queue.id },
    select: { status: true },
  });
  return {
    regularCallsSincePriority: claim?.status === "APPROVED"
      ? 0
      : { increment: 1 },
  };
}
