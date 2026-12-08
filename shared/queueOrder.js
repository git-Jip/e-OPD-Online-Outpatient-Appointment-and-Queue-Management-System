/* Single source of truth for queue serving order.
 *
 * This rule used to live in four places -- the secretary board, the patient's
 * people-ahead count, the third-in-line SMS, and the OPD staff queue view --
 * and they had already drifted apart: the staff view ignored queue status
 * entirely, so it showed a different order than the board. proposed-project.md
 * requires the third-in-line SMS to fire on the same order the board shows, so
 * the rule belongs in exactly one function that all four call.
 *
 * Pure functions over already-fetched rows. No Prisma import, so the ordering
 * stays cheap to unit-test without a database.
 */

export const QUEUE_LANES = {
  SCHEDULE: "SCHEDULE",
  APPOINTMENT: "APPOINTMENT",
};

const activeStatusRank = { SERVING: 0, CALLED: 1 };
const WAITING = "WAITING";
export const DEFAULT_PRIORITY_INTERVAL = 3;
export const MIN_PRIORITY_INTERVAL = 2;
export const MAX_PRIORITY_INTERVAL = 100;

export function priorityIntervalOf(value) {
  return Number.isInteger(value) && value >= MIN_PRIORITY_INTERVAL && value <= MAX_PRIORITY_INTERVAL
    ? value : DEFAULT_PRIORITY_INTERVAL;
}

// Completing saved doctor work uses the same combined clinic order as the
// board. An existing consultation/call stays ahead of waiting patients.
export function offlineDoctorCompletionTarget(entries, session) {
  if (!session || !["OPEN", "PAUSED"].includes(session.status)) return null;
  const first = orderQueueBoard(entries, session).find(entry => ["SERVING", "CALLED", "WAITING"].includes(entry.status));
  if (!first?.appointment) return null;
  if (first.status === "SERVING") return first.appointment.status === "IN_CONSULTATION" ? first : null;
  if (session.status !== "OPEN" || !["IN_QUEUE", "CHECKED_IN"].includes(first.appointment.status)) return null;
  return first;
}

/* The booking path determines both the queue lane and consultation price.
 * Existing walk-ins are marked SCHEDULE by the walk-in routing migration. */
export function queueLaneOf(appointment) {
  if (!appointment) {
    return QUEUE_LANES.SCHEDULE;
  }
  return appointment.bookingPath === "SCHEDULE"
    ? QUEUE_LANES.SCHEDULE
    : QUEUE_LANES.APPOINTMENT;
}

function hasApprovedPriority(entry) {
  return entry.priorityRequest?.status === "APPROVED";
}

function startTimeOf(entry) {
  return entry.appointment?.startTime ?? "";
}

function byStartTimeThenNumber(left, right) {
  return (
    startTimeOf(left).localeCompare(startTimeOf(right)) ||
    left.queueNumber - right.queueNumber
  );
}

// Called only when a pending claim is approved, over the saved waiting order.
// Earlier approved patients are anchors: never cross them or move this patient
// backward. A priority already near the front may precede two regular turns.
export function placeApprovedPriority(entries, queueId, { regularCallsSincePriority = 0, priorityInterval } = {}) {
  const currentIndex = entries.findIndex(entry => entry.id === queueId);
  const patient = entries[currentIndex];
  if (!patient || patient.status !== WAITING || !hasApprovedPriority(patient) ||
    queueLaneOf(patient.appointment) !== QUEUE_LANES.SCHEDULE) return [...entries];
  const interval = priorityIntervalOf(priorityInterval);
  let nextPriorityIndex = Math.max(0, interval - 1 - regularCallsSincePriority);
  for (let index = 0; index < currentIndex; index++) {
    if (hasApprovedPriority(entries[index])) nextPriorityIndex = index + interval;
  }
  const targetIndex = Math.min(currentIndex, nextPriorityIndex);
  const ordered = [...entries];
  ordered.splice(currentIndex, 1);
  ordered.splice(targetIndex, 0, patient);
  return ordered;
}

// Only a deliberate policy change rebuilds existing waiting positions. Ordinary
// approvals retain their forward-only placement and earlier priority anchors.
// Calls already made count toward the current cycle; active patients and booked
// appointments are never included in this saved by-schedule waiting order.
export function rebalanceWaitingPriority(entries, session = {}) {
  const waiting = orderQueueBoard(entries, session).filter(entry => entry.status === WAITING && entry.lane === QUEUE_LANES.SCHEDULE);
  const priority = waiting.filter(hasApprovedPriority);
  const regular = waiting.filter(entry => !hasApprovedPriority(entry));
  const ordered = [];
  const interval = priorityIntervalOf(session.priorityInterval);
  let regularIndex = 0, priorityIndex = 0;
  let regularCalls = session.regularCallsSincePriority ?? 0;
  while (regularIndex < regular.length || priorityIndex < priority.length) {
    if (priorityIndex < priority.length && (regularCalls >= interval - 1 || regularIndex === regular.length)) {
      ordered.push(priority[priorityIndex++]);
      regularCalls = 0;
    } else {
      ordered.push(regular[regularIndex++]);
      regularCalls++;
    }
  }
  return ordered;
}

// Booked patients hold their slot; schedule patients fill the time around them.
function mergeLanes(appointmentLane, scheduleLane) {
  const merged = [];
  let appointmentIndex = 0;
  let scheduleIndex = 0;

  while (
    appointmentIndex < appointmentLane.length &&
    scheduleIndex < scheduleLane.length
  ) {
    // Ties go to the booked patient: they asked for this specific time.
    const scheduleGoesFirst =
      startTimeOf(scheduleLane[scheduleIndex]).localeCompare(
        startTimeOf(appointmentLane[appointmentIndex]),
      ) < 0;
    merged.push(
      scheduleGoesFirst
        ? scheduleLane[scheduleIndex++]
        : appointmentLane[appointmentIndex++],
    );
  }

  return [
    ...merged,
    ...appointmentLane.slice(appointmentIndex),
    ...scheduleLane.slice(scheduleIndex),
  ];
}

function withLane(entry, boardPosition) {
  return {
    ...entry,
    lane: queueLaneOf(entry.appointment),
    boardPosition,
  };
}

/* Returns every entry in serving order, each tagged with its lane and its
 * global boardPosition. Finished entries keep their place at the end and carry
 * a null position, because they are no longer in line. */
export function orderQueueBoard(entries, { scheduleQueueOrder = [] } = {}) {
  const active = entries
    .filter((entry) => entry.status in activeStatusRank)
    .sort(
      (left, right) =>
        activeStatusRank[left.status] - activeStatusRank[right.status] ||
        left.queueNumber - right.queueNumber,
    );

  const waiting = entries.filter((entry) => entry.status === WAITING);

  const finished = entries
    .filter(
      (entry) => !(entry.status in activeStatusRank) && entry.status !== WAITING,
    )
    .sort((left, right) => left.queueNumber - right.queueNumber);

  const savedPositions = new Map(scheduleQueueOrder.map((id, index) => [id, index]));
  const lane = (name) =>
    waiting
      .filter((entry) => queueLaneOf(entry.appointment) === name)
      .sort(name === QUEUE_LANES.APPOINTMENT ? byStartTimeThenNumber : (left, right) =>
        (savedPositions.get(left.id) ?? Infinity) - (savedPositions.get(right.id) ?? Infinity) ||
        left.queueNumber - right.queueNumber);

  const inLine = [
    ...active,
    ...mergeLanes(
      lane(QUEUE_LANES.APPOINTMENT),
      lane(QUEUE_LANES.SCHEDULE),
    ),
  ];

  return [
    ...inLine.map((entry, index) => withLane(entry, index + 1)),
    ...finished.map((entry) => withLane(entry, null)),
  ];
}
