export const terminalAppointmentStatuses = [
  "CANCELLED",
  "NO_SHOW",
  "REJECTED",
  "EXPIRED",
];

export const APPOINTMENT_CHECK_IN_GRACE_MINUTES = 15;

export function appointmentTimeToMinutes(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function appointmentMinutesToTime(value) {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(
    value % 60,
  ).padStart(2, "0")}`;
}

export function appointmentIntervalsOverlap(first, second) {
  return (
    appointmentTimeToMinutes(first.startTime) <
      appointmentTimeToMinutes(second.endTime) &&
    appointmentTimeToMinutes(first.endTime) >
      appointmentTimeToMinutes(second.startTime)
  );
}

export function fullAppointmentSlot(window, startTime) {
  const windowStart = appointmentTimeToMinutes(window.startTime);
  const windowEnd = appointmentTimeToMinutes(window.endTime);
  const start = appointmentTimeToMinutes(startTime);
  const duration = window.slotDurationMinutes;
  if (
    !Number.isInteger(duration) ||
    duration <= 0 ||
    start < windowStart ||
    start + duration > windowEnd ||
    (start - windowStart) % duration !== 0
  ) {
    return null;
  }
  return { startTime, endTime: appointmentMinutesToTime(start + duration) };
}

/* Every slot the windows produce, each carrying why it cannot be requested.
 * The patient scheduler needs the taken ones too: a time that disappears looks
 * like a time the doctor never offered, so it is listed and refused instead. */
export function listAppointmentSlots(
  windows,
  unavailableExceptions,
  appointments,
  currentTime = null,
) {
  const slots = new Map();
  for (const window of windows) {
    if (!Number.isInteger(window.slotDurationMinutes) || window.slotDurationMinutes <= 0) {
      continue;
    }
    const end = appointmentTimeToMinutes(window.endTime);
    for (
      let start = appointmentTimeToMinutes(window.startTime);
      start + window.slotDurationMinutes <= end;
      start += window.slotDurationMinutes
    ) {
      const startTime = appointmentMinutesToTime(start);
      const slot = fullAppointmentSlot(window, startTime);
      if (!slot) {
        continue;
      }

      let reason = null;
      if (currentTime && startTime <= currentTime) {
        reason = "PAST";
      } else if (
        unavailableExceptions.some(
          (exception) =>
            !exception.startTime ||
            !exception.endTime ||
            appointmentIntervalsOverlap(slot, exception),
        )
      ) {
        reason = "UNAVAILABLE";
      } else if (
        appointments.some((appointment) =>
          appointmentIntervalsOverlap(slot, appointment),
        )
      ) {
        reason = "TAKEN";
      }

      const entry = { ...slot, available: reason === null, reason };
      const existing = slots.get(startTime);
      /* Overlapping windows can offer the same start time; the one that can
       * still be booked wins. */
      if (!existing || (!existing.available && entry.available)) {
        slots.set(startTime, entry);
      }
    }
  }
  return [...slots.values()].sort((left, right) =>
    left.startTime.localeCompare(right.startTime),
  );
}

export function listOpenAppointmentTimes(
  windows,
  unavailableExceptions,
  appointments,
  currentTime = null,
) {
  return listAppointmentSlots(
    windows,
    unavailableExceptions,
    appointments,
    currentTime,
  )
    .filter((slot) => slot.available)
    .map(({ startTime, endTime }) => ({ startTime, endTime }));
}
