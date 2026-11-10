import { prisma } from "../config/prisma.js";
import { buildDayWindows, toDatabaseDate } from "./doctorService.js";

function dateText(date) {
  return date.toISOString().slice(0, 10);
}

function clinicWindows(schedules, exceptions, date) {
  const cancellations = exceptions.filter((exception) => exception.type === "UNAVAILABLE");
  if (cancellations.some((exception) => !exception.startTime || !exception.endTime)) return [];

  const applicable = schedules.filter((schedule) => schedule.effectiveFrom <= date &&
    (!schedule.effectiveUntil || schedule.effectiveUntil >= date));
  const windows = buildDayWindows(applicable, exceptions, date) ?? [];
  return windows.flatMap((window) => cancellations.reduce((remaining, exception) =>
    remaining.flatMap((period) => {
      if (exception.startTime >= period.endTime || exception.endTime <= period.startTime) return [period];
      return [
        ...(exception.startTime > period.startTime ? [{ ...period, endTime: exception.startTime }] : []),
        ...(exception.endTime < period.endTime ? [{ ...period, startTime: exception.endTime }] : []),
      ];
    }), [{ startTime: window.startTime, endTime: window.endTime, bookingMethod: window.bookingMethod }]))
    .filter((window) => window.startTime < window.endTime)
    .sort((left, right) => left.startTime.localeCompare(right.startTime) || left.endTime.localeCompare(right.endTime));
}

export async function listStaffSchedules({ date: selectedDate }, database = prisma) {
  const date = toDatabaseDate(selectedDate);
  const doctors = await database.doctor.findMany({
    where: { user: { status: "ACTIVE" } },
    select: {
      id: true, firstName: true, middleName: true, lastName: true, suffix: true,
      specialization: true, roomNumber: true, isAcceptingAppointments: true,
      schedules: {
        where: { isActive: true, OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: date } }] },
        select: {
          id: true, dayOfWeek: true, startTime: true, endTime: true, bookingMethod: true,
          patientBookingOpensAt: true, slotDurationMinutes: true, effectiveFrom: true, effectiveUntil: true,
        },
        orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }, { effectiveFrom: "asc" }],
      },
      scheduleExceptions: {
        where: { exceptionDate: date },
        select: { id: true, type: true, startTime: true, endTime: true, reason: true },
        orderBy: [{ startTime: "asc" }, { id: "asc" }],
      },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
  });

  return {
    date: selectedDate,
    doctors: doctors.map((doctor) => ({
      id: doctor.id,
      name: [doctor.firstName, doctor.middleName, doctor.lastName, doctor.suffix].filter(Boolean).join(" "),
      specialization: doctor.specialization,
      roomNumber: doctor.roomNumber,
      isAcceptingAppointments: doctor.isAcceptingAppointments,
      schedules: doctor.schedules.map((schedule) => ({
        ...schedule, effectiveFrom: dateText(schedule.effectiveFrom),
        effectiveUntil: schedule.effectiveUntil ? dateText(schedule.effectiveUntil) : null,
      })),
      windows: clinicWindows(doctor.schedules, doctor.scheduleExceptions, date),
      exceptions: doctor.scheduleExceptions,
    })),
  };
}
