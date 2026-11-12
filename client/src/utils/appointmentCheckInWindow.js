const HOSPITAL_TIME_ZONE = "Asia/Manila";

export const APPOINTMENT_CHECK_IN_EARLY_MINUTES = 30;
export const APPOINTMENT_CHECK_IN_GRACE_MINUTES = 15;

const hospitalDateTimeFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: HOSPITAL_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function hospitalDateTime(now) {
  const parts = Object.fromEntries(
    hospitalDateTimeFormatter
      .formatToParts(now)
      .filter(({ type }) => type !== "literal")
      .map(({ type, value }) => [type, value]),
  );

  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

function timeToMinutes(value) {
  const [hours, minutes] = String(value).split(":").map(Number);
  return hours * 60 + minutes;
}

function formatClockTime(value) {
  const normalized = ((value % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;
  const displayHours = hours % 12 || 12;
  const period = hours < 12 ? "AM" : "PM";

  return `${displayHours}:${String(minutes).padStart(2, "0")} ${period}`;
}

export function getHospitalDateText(now = new Date()) {
  return hospitalDateTime(now).date;
}

export function isAppointmentStartReached(appointment, now = new Date()) {
  const current = hospitalDateTime(now);
  return appointment.appointmentDate === current.date &&
    current.minutes >= timeToMinutes(appointment.startTime);
}

/**
 * Mirrors the server's hospital-local check-in policy for UI presentation.
 * Confirmed by-schedule and legacy checked-in rows keep their same-day
 * recovery behavior instead of using the reserved appointment window.
 */
export function getAppointmentCheckInWindow(appointment, now = new Date()) {
  const current = hospitalDateTime(now);

  if (appointment.appointmentDate !== current.date) {
    return { phase: "OTHER_DATE", canCheckIn: false };
  }

  const usesReservedWindow =
    appointment.status === "CONFIRMED" &&
    appointment.bookingPath !== "SCHEDULE";

  if (!usesReservedWindow) {
    return { phase: "OPEN", canCheckIn: true };
  }

  const startMinutes = timeToMinutes(appointment.startTime);
  const opensAt = startMinutes - APPOINTMENT_CHECK_IN_EARLY_MINUTES;
  const closesAt = startMinutes + APPOINTMENT_CHECK_IN_GRACE_MINUTES;

  if (current.minutes < opensAt) {
    return {
      phase: "EARLY",
      canCheckIn: false,
      opensAt: formatClockTime(opensAt),
    };
  }

  if (current.minutes > closesAt) {
    return {
      phase: "LATE",
      canCheckIn: false,
      closesAt: formatClockTime(closesAt),
    };
  }

  return { phase: "OPEN", canCheckIn: true };
}

// A patient who is already at the clinic may be called before the booked time.
// An unarrived reservation can only be called while its arrival grace is open.
export function getAppointmentCallWindow(appointment, now = new Date()) {
  const current = hospitalDateTime(now);
  if (appointment.appointmentDate !== current.date) {
    return { phase: "OTHER_DATE", canCall: false };
  }
  if (appointment.bookingPath === "APPOINTMENT" && appointment.status === "CONFIRMED" &&
    !appointment.queue && !appointment.checkedInAt &&
    current.minutes > timeToMinutes(appointment.startTime) + APPOINTMENT_CHECK_IN_GRACE_MINUTES) {
    return { phase: "LATE", canCall: false };
  }
  return { phase: "OPEN", canCall: true };
}
