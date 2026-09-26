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

// Every third slot of the by-schedule lane belongs to a verified priority
// patient. Priority no longer clears the whole line ahead of it: it interleaves,
// so regular patients keep moving even when several claims are approved.
const PRIORITY_SLOT_INTERVAL = 3;

/* A counter walk-in is first-come by definition, whatever bookingPath says.
 * walkInService never sets bookingPath, so walk-ins carry the schema default of
 * APPOINTMENT. That column also picks the consultation price rule, so it is not
 * safe to rewrite -- the lane is derived here instead. */
export function queueLaneOf(appointment) {
  if (!appointment) {
    return QUEUE_LANES.SCHEDULE;
  }
  if (appointment.source === "WALK_IN") {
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

// regular 1, regular 2, priority 1, regular 3, regular 4, priority 2, ...
function interleavePriority(entries) {
  const priority = entries.filter(hasApprovedPriority);
  const regular = entries.filter((entry) => !hasApprovedPriority(entry));
  const ordered = [];

  while (priority.length > 0 || regular.length > 0) {
    const isPrioritySlot = (ordered.length + 1) % PRIORITY_SLOT_INTERVAL === 0;
    // On a priority slot with nobody to promote, fall through to the next
    // regular patient; once regulars run out, the rest of the priority entries
    // follow in order rather than leaving gaps.
    const takePriority = isPrioritySlot
      ? priority.length > 0
      : regular.length === 0;
    ordered.push(takePriority ? priority.shift() : regular.shift());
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
export function orderQueueBoard(entries) {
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

  const lane = (name) =>
    waiting
      .filter((entry) => queueLaneOf(entry.appointment) === name)
      .sort(byStartTimeThenNumber);

  const inLine = [
    ...active,
    ...mergeLanes(
      lane(QUEUE_LANES.APPOINTMENT),
      interleavePriority(lane(QUEUE_LANES.SCHEDULE)),
    ),
  ];

  return [
    ...inLine.map((entry, index) => withLane(entry, index + 1)),
    ...finished.map((entry) => withLane(entry, null)),
  ];
}
