import { prisma } from "../config/prisma.js";

const dayOfWeekByIndex = [
  "SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY",
];

function latestTime(times) {
  return times.filter(Boolean).sort((left, right) => right.localeCompare(left))[0] ?? null;
}

/** Returns the final clinic end for a doctor/date, across all daily sessions. */
export async function resolveClinicEndTime(
  { doctorId, clinicDate },
  database = prisma,
) {
  const dateText = clinicDate instanceof Date
    ? clinicDate.toISOString().slice(0, 10)
    : clinicDate;
  const date = new Date(`${dateText}T00:00:00.000Z`);
  const dayOfWeek = dayOfWeekByIndex[date.getUTCDay()];
  const [schedules, exceptions] = await Promise.all([
    database.doctorSchedule.findMany({
      where: {
        doctorId,
        dayOfWeek,
        isActive: true,
        effectiveFrom: { lte: date },
        OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: date } }],
      },
      select: { endTime: true },
    }),
    database.scheduleException.findMany({
      where: { doctorId, exceptionDate: date },
      select: { type: true, startTime: true, endTime: true },
    }),
  ]);
  const isUnavailableForWholeDay = exceptions.some(
    (exception) => exception.type === "UNAVAILABLE" &&
      !exception.startTime && !exception.endTime,
  );
  const configuredEndTime = latestTime([
    ...(isUnavailableForWholeDay ? [] : schedules.map((schedule) => schedule.endTime)),
    ...exceptions.filter((exception) => exception.type === "AVAILABLE_OVERRIDE")
      .map((exception) => exception.endTime),
  ]);
  if (configuredEndTime) return configuredEndTime;

  const latestAppointment = await database.appointment.findFirst({
    where: { doctorId, appointmentDate: date },
    orderBy: { endTime: "desc" },
    select: { endTime: true },
  });
  return latestAppointment?.endTime ?? null;
}
