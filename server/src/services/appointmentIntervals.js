export const terminalAppointmentStatuses = [
  "CANCELLED",
  "NO_SHOW",
  "REJECTED",
  "EXPIRED",
];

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

export function listOpenAppointmentTimes(
  windows,
  unavailableExceptions,
  appointments,
  currentTime = null,
) {
  const times = new Map();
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
      if (!slot || (currentTime && startTime <= currentTime)) {
        continue;
      }
      if (
        unavailableExceptions.some(
          (exception) =>
            !exception.startTime ||
            !exception.endTime ||
            appointmentIntervalsOverlap(slot, exception),
        ) ||
        appointments.some((appointment) =>
          appointmentIntervalsOverlap(slot, appointment),
        )
      ) {
        continue;
      }
      times.set(startTime, slot);
    }
  }
  return [...times.values()].sort((left, right) =>
    left.startTime.localeCompare(right.startTime),
  );
}
