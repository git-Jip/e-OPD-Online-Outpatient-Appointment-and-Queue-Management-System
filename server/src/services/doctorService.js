import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import {
  getBusinessDateText,
  getBusinessTimeText,
} from "../common/utils/date.js";

const days = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

export function toDatabaseDate(dateString) {
  return new Date(`${dateString}T00:00:00.000Z`);
}

function timeToMinutes(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function minutesToTime(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60)
    .toString()
    .padStart(2, "0");
  const minutes = (totalMinutes % 60).toString().padStart(2, "0");
  return `${hours}:${minutes}`;
}

function overlaps(startTime, endTime, exception) {
  if (!exception.startTime || !exception.endTime) {
    return true;
  }

  return (
    timeToMinutes(startTime) < timeToMinutes(exception.endTime) &&
    timeToMinutes(endTime) > timeToMinutes(exception.startTime)
  );
}

export async function listAvailableDoctors() {
  const doctors = await prisma.doctor.findMany({
    where: {
      isAcceptingAppointments: true,
      user: { status: "ACTIVE" },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });

  return doctors.map((doctor) => ({
    id: doctor.id,
    name: [doctor.firstName, doctor.middleName, doctor.lastName, doctor.suffix]
      .filter(Boolean)
      .join(" "),
    specialization: doctor.specialization,
    department: doctor.department,
    roomNumber: doctor.roomNumber,
    bookingMode: doctor.bookingMode,
  }));
}

async function findBookableDoctor(doctorId) {
  const doctor = await prisma.doctor.findFirst({
    where: {
      id: doctorId,
      isAcceptingAppointments: true,
      user: { status: "ACTIVE" },
    },
  });

  if (!doctor) {
    throw new AppError("This doctor is not accepting appointments.", 404);
  }

  return doctor;
}

function toDoctorSummary(doctor) {
  return {
    id: doctor.id,
    name: [doctor.firstName, doctor.middleName, doctor.lastName, doctor.suffix]
      .filter(Boolean)
      .join(" "),
    specialization: doctor.specialization,
    bookingMode: doctor.bookingMode,
  };
}

export async function getDoctorAvailability(doctorId, dateString) {
  const currentDate = getBusinessDateText();
  if (dateString < currentDate) {
    throw new AppError("Availability cannot be requested for a past date.", 400);
  }

  const date = toDatabaseDate(dateString);
  const doctor = await findBookableDoctor(doctorId);

  const [schedules, exceptions, appointments] = await Promise.all([
    prisma.doctorSchedule.findMany({
      where: {
        doctorId,
        dayOfWeek: days[date.getUTCDay()],
        isActive: true,
        effectiveFrom: { lte: date },
        OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: date } }],
      },
      orderBy: { startTime: "asc" },
    }),
    prisma.scheduleException.findMany({
      where: { doctorId, exceptionDate: date },
    }),
    prisma.appointment.findMany({
      where: {
        doctorId,
        appointmentDate: date,
        status: { notIn: ["CANCELLED", "NO_SHOW"] },
      },
      select: { startTime: true },
    }),
  ]);

  const unavailableExceptions = exceptions.filter(
    (exception) => exception.type === "UNAVAILABLE",
  );

  if (
    unavailableExceptions.some(
      (exception) => !exception.startTime && !exception.endTime,
    )
  ) {
    return { doctor, date: dateString, slots: [] };
  }

  const scheduleWindows = schedules.map((schedule) => ({
    scheduleId: schedule.id,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    patientBookingOpensAt: schedule.patientBookingOpensAt,
    slotDurationMinutes: schedule.slotDurationMinutes,
    maxPatients: schedule.maxPatients,
  }));

  for (const exception of exceptions.filter(
    (item) =>
      item.type === "AVAILABLE_OVERRIDE" && item.startTime && item.endTime,
  )) {
    scheduleWindows.push({
      scheduleId: null,
      startTime: exception.startTime,
      endTime: exception.endTime,
      patientBookingOpensAt: "06:00",
      slotDurationMinutes: 30,
      maxPatients: 1,
    });
  }

  const bookingCounts = appointments.reduce((counts, appointment) => {
    counts.set(appointment.startTime, (counts.get(appointment.startTime) ?? 0) + 1);
    return counts;
  }, new Map());

  const slots = [];
  const currentTime =
    dateString === currentDate ? getBusinessTimeText() : null;
  const isFutureDate = dateString > currentDate;
  const bookingOpensAt =
    scheduleWindows
      .map((window) => window.patientBookingOpensAt)
      .sort((left, right) => left.localeCompare(right))[0] ?? null;

  for (const window of scheduleWindows) {
    let start = timeToMinutes(window.startTime);
    const windowEnd = timeToMinutes(window.endTime);
    const isBookingOpen =
      !isFutureDate &&
      (!currentTime || currentTime >= window.patientBookingOpensAt);

    while (start + window.slotDurationMinutes <= windowEnd) {
      const startTime = minutesToTime(start);
      const endTime = minutesToTime(start + window.slotDurationMinutes);
      const isUnavailable = unavailableExceptions.some((exception) =>
        overlaps(startTime, endTime, exception),
      );
      const booked = bookingCounts.get(startTime) ?? 0;

      if (
        !isUnavailable &&
        isBookingOpen &&
        booked < window.maxPatients &&
        (!currentTime || startTime > currentTime)
      ) {
        slots.push({
          scheduleId: window.scheduleId,
          startTime,
          endTime,
          remainingCapacity: window.maxPatients - booked,
        });
      }

      start += window.slotDurationMinutes;
    }
  }

  const uniqueSlots = Array.from(
    new Map(slots.map((slot) => [slot.startTime, slot])).values(),
  ).sort((left, right) => left.startTime.localeCompare(right.startTime));

  return {
    doctor: toDoctorSummary(doctor),
    date: dateString,
    hasClinicSchedule: scheduleWindows.length > 0,
    bookingOpensAt,
    bookingStatus: isFutureDate
      ? "FUTURE_DATE"
      : slots.length > 0
        ? "OPEN"
        : bookingOpensAt && currentTime && currentTime < bookingOpensAt
          ? "NOT_OPEN"
          : "NO_SLOTS",
    slots: uniqueSlots,
  };
}

export async function getDoctorMonthlyAvailability(doctorId, monthString) {
  const doctor = await findBookableDoctor(doctorId);
  const currentDate = getBusinessDateText();
  const [year, month] = monthString.split("-").map(Number);
  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  const lastDay = new Date(Date.UTC(year, month, 0));
  const days = [];

  for (
    let day = new Date(firstDay);
    day <= lastDay;
    day.setUTCDate(day.getUTCDate() + 1)
  ) {
    const dateText = day.toISOString().slice(0, 10);

    if (dateText < currentDate) {
      continue;
    }

    const availability = await getDoctorAvailability(doctorId, dateText);
    days.push({
      date: dateText,
      available: availability.slots.length > 0,
      slotCount: availability.slots.length,
      hasClinicSchedule: availability.hasClinicSchedule,
      bookingOpensAt: availability.bookingOpensAt,
      bookingStatus: availability.bookingStatus,
    });
  }

  return {
    doctor: toDoctorSummary(doctor),
    month: monthString,
    days,
  };
}
