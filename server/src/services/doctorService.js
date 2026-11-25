import { prisma } from "../config/prisma.js";
import { doctorPictureMetadata } from "./doctorPicturePresentation.js";
import { formatDoctorName } from "../../../shared/doctorName.js";
import { AppError } from "../common/utils/AppError.js";
import {
  getBusinessDateText,
  getBusinessTimeText,
} from "../common/utils/date.js";
import { listAppointmentSlots } from "./appointmentIntervals.js";

const days = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];
const clinicDayOrder = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
];

/* Consultation type resolution.
 *
 * A weekly window's own bookingMethod is the only word on what a doctor accepts
 * that day. There is deliberately no doctor-wide mode beside it: a second gate
 * could only ever switch a configured window off invisibly. Doctors stop taking
 * work through isAcceptingAppointments instead. */
const methodsByWindow = {
  SCHEDULE: ["SCHEDULE"],
  APPOINTMENT: ["APPOINTMENT"],
  BOTH: ["SCHEDULE", "APPOINTMENT"],
};

function windowAllowsMethod(window, method) {
  return (methodsByWindow[window.bookingMethod] ?? []).includes(method);
}

function groupWeeklyHours(schedules, method) {
  return clinicDayOrder.flatMap((dayOfWeek) => {
    const sessions = schedules
      .filter((schedule) => schedule.dayOfWeek === dayOfWeek && windowAllowsMethod(schedule, method))
      .sort((left, right) => left.startTime.localeCompare(right.startTime) ||
        left.endTime.localeCompare(right.endTime) || left.effectiveFrom - right.effectiveFrom)
      .map((schedule) => ({
        startTime: schedule.startTime,
        endTime: schedule.endTime,
        slotDurationMinutes: schedule.slotDurationMinutes,
        effectiveFrom: schedule.effectiveFrom.toISOString().slice(0, 10),
        effectiveUntil: schedule.effectiveUntil?.toISOString().slice(0, 10) ?? null,
        ...(method === "SCHEDULE" ? { bookingOpensAt: schedule.patientBookingOpensAt } : {}),
      }));
    if (!sessions.length) return [];
    return [{
      dayOfWeek,
      ...(method === "SCHEDULE" ? { bookingOpensAt: sessions.map((session) => session.bookingOpensAt).sort()[0] } : {}),
      sessions,
    }];
  });
}

export function toDatabaseDate(dateString) {
  return new Date(`${dateString}T00:00:00.000Z`);
}

function serializeConsultationPriceRule(rule) {
  if (!rule) {
    return null;
  }

  return {
    id: rule.id,
    code: rule.code,
    name: rule.name,
    amount: Number(rule.amount),
  };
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

export const NEXT_CLINIC_LOOKAHEAD_DAYS = 30;
const patientBookingMethods = ["SCHEDULE", "APPOINTMENT"];
const millisecondsPerDay = 86_400_000;

function dateKey(value) {
  return value.toISOString().slice(0, 10);
}

/* The directory's "next clinic" hint. It walks the coming dates with the same
 * buildDayWindows rules the scheduler uses, so a card cannot report a day as open
 * when the scheduler would show it closed. Today counts only while one of its
 * windows has not yet ended; `until` is the latest end among those windows.
 * Returns null when no bookable date falls inside the lookahead. */
export function findNextClinicDate({ schedules, exceptions, currentDate, currentTime }) {
  const start = toDatabaseDate(currentDate);

  for (let offset = 0; offset < NEXT_CLINIC_LOOKAHEAD_DAYS; offset += 1) {
    const date = new Date(start.getTime() + offset * millisecondsPerDay);
    const dateText = dateKey(date);
    const dayExceptions = exceptions.filter(
      (exception) => dateKey(exception.exceptionDate) === dateText,
    );
    const windows = buildDayWindows(
      schedules.filter((schedule) => scheduleAppliesOn(schedule, date)),
      dayExceptions,
      date,
    ) ?? [];
    const remaining = windows.filter((window) =>
      dateText !== currentDate || !currentTime || window.endTime > currentTime,
    );
    const methods = patientBookingMethods.filter((method) =>
      remaining.some((window) => windowAllowsMethod(window, method)),
    );

    if (methods.length > 0) {
      const until = remaining.reduce(
        (latest, window) => (window.endTime > latest ? window.endTime : latest),
        "",
      );
      return { date: dateText, methods, until };
    }
  }

  return null;
}

export async function listAvailableDoctors() {
  const currentDateText = getBusinessDateText();
  const currentDate = toDatabaseDate(currentDateText);
  const currentTime = getBusinessTimeText();
  const doctors = await prisma.doctor.findMany({
    where: {
      isAcceptingAppointments: true,
      user: { status: "ACTIVE" },
    },
    include: {
      schedules: {
        where: {
          isActive: true,
          OR: [
            { effectiveUntil: null },
            { effectiveUntil: { gte: currentDate } },
          ],
        },
        select: {
          dayOfWeek: true,
          startTime: true,
          endTime: true,
          patientBookingOpensAt: true,
          bookingMethod: true,
          slotDurationMinutes: true,
          effectiveFrom: true,
          effectiveUntil: true,
        },
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const lookaheadEnd = new Date(
    currentDate.getTime() + (NEXT_CLINIC_LOOKAHEAD_DAYS - 1) * millisecondsPerDay,
  );
  const lookaheadExceptions = doctors.length > 0
    ? await prisma.scheduleException.findMany({
        where: {
          doctorId: { in: doctors.map((doctor) => doctor.id) },
          exceptionDate: { gte: currentDate, lte: lookaheadEnd },
        },
      })
    : [];
  const exceptionsByDoctor = lookaheadExceptions.reduce((groups, exception) => {
    groups.set(exception.doctorId, [...(groups.get(exception.doctorId) ?? []), exception]);
    return groups;
  }, new Map());
  const consultationPriceRules = doctors.length > 0
    ? await prisma.doctorServicePriceRule.findMany({
        where: {
          doctorId: { in: doctors.map((doctor) => doctor.id) },
          code: { in: ["OPD_CONSULTATION", "OPD_SCHEDULE_CONSULTATION"] },
          isActive: true,
          removedAt: null,
        },
      })
    : [];
  const consultationPriceRuleByCode = new Map(
    consultationPriceRules.map((rule) => [
      `${rule.doctorId}:${rule.code}`,
      serializeConsultationPriceRule(rule),
    ]),
  );

  return doctors.map((doctor) => {
    const nextClinic = findNextClinicDate({
      schedules: doctor.schedules,
      exceptions: exceptionsByDoctor.get(doctor.id) ?? [],
      currentDate: currentDateText,
      currentTime,
    });
    const clinicSchedule = groupWeeklyHours(doctor.schedules, "SCHEDULE");
    const appointmentSchedule = groupWeeklyHours(doctor.schedules, "APPOINTMENT");

    return {
      id: doctor.id,
      name: formatDoctorName(doctor),
      profilePicture: doctorPictureMetadata(doctor),
      specialization: doctor.specialization,
      subSpecialization: doctor.subSpecialization ?? null,
      roomNumber: doctor.roomNumber,
      bio: doctor.bio ?? "",
      // What this doctor offers is the union of their active windows.
      methods: ["SCHEDULE", "APPOINTMENT"].filter((method) =>
        doctor.schedules.some((schedule) =>
          (methodsByWindow[schedule.bookingMethod] ?? []).includes(method),
        ),
      ),
      // Directory hints only: a published window is not a guaranteed free slot.
      nextClinicDate: nextClinic?.date ?? null,
      nextClinicMethods: nextClinic?.methods ?? [],
      acceptingToday: nextClinic?.date === currentDateText,
      acceptingTodayUntil: nextClinic?.date === currentDateText ? nextClinic.until : null,
      clinicDays: clinicSchedule.map((schedule) => schedule.dayOfWeek),
      clinicSchedule,
      appointmentDays: appointmentSchedule.map((schedule) => schedule.dayOfWeek),
      appointmentSchedule,
      consultationPriceRule:
        consultationPriceRuleByCode.get(`${doctor.id}:OPD_CONSULTATION`) ?? null,
      scheduleConsultationPriceRule:
        consultationPriceRuleByCode.get(`${doctor.id}:OPD_SCHEDULE_CONSULTATION`) ?? null,
    };
  });
}

async function findBookableDoctor(doctorId, database = prisma) {
  const doctor = await database.doctor.findFirst({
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
    name: formatDoctorName(doctor),
    specialization: doctor.specialization,
    subSpecialization: doctor.subSpecialization ?? null,
  };
}

/* Builds one day's bookable windows from already-fetched rows.
 *
 * Pure, so getDoctorAvailability can call it for a single date and the monthly
 * view can call it 30 times without re-querying. Returns null when the whole
 * day is blocked by a full-day unavailability. */
export function buildDayWindows(schedules, exceptions, date) {
  const dayName = days[date.getUTCDay()];
  const unavailableExceptions = exceptions.filter(
    (exception) => exception.type === "UNAVAILABLE",
  );

  if (
    unavailableExceptions.some(
      (exception) => !exception.startTime && !exception.endTime,
    )
  ) {
    return null;
  }

  const windows = schedules
    .filter((schedule) => schedule.dayOfWeek === dayName)
    .map((schedule) => ({
      scheduleId: schedule.id,
      startTime: schedule.startTime,
      endTime: schedule.endTime,
      patientBookingOpensAt: schedule.patientBookingOpensAt,
      slotDurationMinutes: schedule.slotDurationMinutes,
      maxPatients: schedule.maxPatients,
      bookingMethod: schedule.bookingMethod,
    }));

  for (const exception of exceptions.filter(
    (item) =>
      item.type === "AVAILABLE_OVERRIDE" && item.startTime && item.endTime,
  )) {
    windows.push({
      scheduleId: null,
      startTime: exception.startTime,
      endTime: exception.endTime,
      patientBookingOpensAt: "06:00",
      slotDurationMinutes: 30,
      maxPatients: 1,
      // An override is a deliberate one-off opening, so it serves whichever
      // path the doctor's mode allows rather than guessing a single method.
      bookingMethod: "BOTH",
    });
  }

  return windows;
}

async function getDoctorDayWindows(doctorId, dateString, database) {
  const date = toDatabaseDate(dateString);
  const [schedules, exceptions] = await Promise.all([
    database.doctorSchedule.findMany({
      where: {
        doctorId,
        dayOfWeek: days[date.getUTCDay()],
        isActive: true,
        effectiveFrom: { lte: date },
        OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: date } }],
      },
      orderBy: { startTime: "asc" },
    }),
    database.scheduleException.findMany({
      where: { doctorId, exceptionDate: date },
    }),
  ]);

  return { windows: buildDayWindows(schedules, exceptions, date) ?? [], exceptions };
}

/* The windows on a date that accept appointment requests. The by-appointment
 * path used to ignore the weekly schedule entirely, which is how a request for
 * 2am on a Sunday reached the secretary. */
export async function getDoctorAppointmentWindows(
  doctorId,
  dateString,
  database = prisma,
) {
  await findBookableDoctor(doctorId, database);
  const { windows } = await getDoctorDayWindows(doctorId, dateString, database);

  return windows
    .filter((window) => windowAllowsMethod(window, "APPOINTMENT"))
    .map((window) => ({
      startTime: window.startTime,
      endTime: window.endTime,
      slotDurationMinutes: window.slotDurationMinutes,
    }));
}

/* Counter queue admission needs actual clinic hours, without online opening
 * times, capacity limits, or an accepting-appointments switch. Remove cancelled
 * portions so a nominal window cannot admit visits after its remaining hours. */
export async function getDoctorScheduleWindows(
  doctorId,
  dateString,
  database = prisma,
) {
  const { windows, exceptions } = await getDoctorDayWindows(doctorId, dateString, database);
  const unavailable = exceptions.filter((exception) => exception.type === "UNAVAILABLE");
  if (unavailable.some((exception) => !exception.startTime || !exception.endTime)) {
    return [];
  }

  return windows.filter((window) => windowAllowsMethod(window, "SCHEDULE"))
    .flatMap((window) => unavailable.reduce((remaining, exception) =>
      remaining.flatMap((period) => {
        if (exception.startTime >= period.endTime || exception.endTime <= period.startTime) {
          return [period];
        }
        return [
          ...(exception.startTime > period.startTime
            ? [{ startTime: period.startTime, endTime: exception.startTime }] : []),
          ...(exception.endTime < period.endTime
            ? [{ startTime: exception.endTime, endTime: period.endTime }] : []),
        ];
      }),
    [{ startTime: window.startTime, endTime: window.endTime }]))
    .filter((window) => window.startTime < window.endTime)
    .sort((left, right) => left.startTime.localeCompare(right.startTime) || left.endTime.localeCompare(right.endTime));
}

/* One day's availability from already-fetched rows.
 *
 * Pure, so a single date and a whole month share exactly one implementation.
 * The monthly view previously called getDoctorAvailability once per day, which
 * cost three sequential queries per day -- roughly ninety for one month. */
function computeDayAvailability({
  schedules,
  exceptions,
  appointments,
  date,
  dateString,
  currentDate,
}) {
  const empty = {
    hasClinicSchedule: false,
    methods: [],
    appointmentWindows: [],
    appointmentTimes: [],
    appointmentSlots: [],
    bookingOpensAt: null,
    bookingStatus: "NO_SLOTS",
    slots: [],
  };

  const unavailableExceptions = exceptions.filter(
    (exception) => exception.type === "UNAVAILABLE",
  );

  const dayWindows = buildDayWindows(schedules, exceptions, date);
  if (!dayWindows) {
    return { ...empty, bookingStatus: "CLINIC_CLOSED" };
  }

  // Clinic slots come only from windows that serve the by-schedule path.
  const scheduleWindows = dayWindows.filter((window) =>
    windowAllowsMethod(window, "SCHEDULE"),
  );
  const appointmentWindows = dayWindows.filter((window) =>
    windowAllowsMethod(window, "APPOINTMENT"),
  );

  const bookingCounts = appointments.reduce((counts, appointment) => {
    counts.set(
      appointment.startTime,
      (counts.get(appointment.startTime) ?? 0) + 1,
    );
    return counts;
  }, new Map());

  const slots = [];
  const currentTime = dateString === currentDate ? getBusinessTimeText() : null;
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

    // Clinic-list registration stays open through the configured end time;
    // only appointment requests require a complete future consultation slot.
    while (start < windowEnd) {
      const startTime = minutesToTime(start);
      const endTime = minutesToTime(Math.min(start + window.slotDurationMinutes, windowEnd));
      const isUnavailable = unavailableExceptions.some((exception) =>
        overlaps(startTime, endTime, exception),
      );
      const booked = bookingCounts.get(startTime) ?? 0;

      if (
        !isUnavailable &&
        isBookingOpen &&
        booked < window.maxPatients &&
        (!currentTime || currentTime < endTime)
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

  /* Every appointment slot of the day, open or not, so the patient scheduler
   * can show a taken time as taken instead of hiding it. */
  const appointmentSlots = listAppointmentSlots(
    appointmentWindows,
    unavailableExceptions,
    // Counter queue registrations carry visit metadata rather than a reserved
    // consultation slot. Online clinic bookings retain their capacity behavior.
    appointments.filter((appointment) =>
      appointment.source !== "WALK_IN" || appointment.bookingPath !== "SCHEDULE",
    ),
    currentTime,
  );
  const appointmentTimes = appointmentSlots
    .filter((slot) => slot.available)
    .map(({ startTime, endTime }) => ({ startTime, endTime }));

  return {
    hasClinicSchedule: scheduleWindows.length > 0,
    /* Which paths this specific date offers, so the patient scheduler stops
     * deciding for itself. A request-only day reports
     * APPOINTMENT with no slots; a clinic day reports SCHEDULE. */
    methods: [
      ...(scheduleWindows.length > 0 ? ["SCHEDULE"] : []),
      ...(appointmentTimes.length > 0 ? ["APPOINTMENT"] : []),
    ],
    appointmentWindows: appointmentWindows.map((window) => ({
      startTime: window.startTime,
      endTime: window.endTime,
      slotDurationMinutes: window.slotDurationMinutes,
    })),
    appointmentTimes,
    appointmentSlots,
    bookingOpensAt,
    bookingStatus: isFutureDate
      ? "FUTURE_DATE"
      : uniqueSlots.length > 0
        ? "OPEN"
        : bookingOpensAt && currentTime && currentTime < bookingOpensAt
          ? "NOT_OPEN"
          : "NO_SLOTS",
    slots: uniqueSlots,
  };
}

function scheduleAppliesOn(schedule, date) {
  return (
    schedule.effectiveFrom <= date &&
    (!schedule.effectiveUntil || schedule.effectiveUntil >= date)
  );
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
        status: { notIn: ["CANCELLED", "NO_SHOW", "REJECTED", "EXPIRED"] },
      },
      select: { startTime: true, endTime: true, source: true, bookingPath: true },
    }),
  ]);

  return {
    doctor: toDoctorSummary(doctor),
    date: dateString,
    ...computeDayAvailability({
      schedules,
      exceptions,
      appointments,
      date,
      dateString,
      currentDate,
    }),
  };
}

export async function getDoctorMonthlyAvailability(doctorId, monthString) {
  const doctor = await findBookableDoctor(doctorId);
  const currentDate = getBusinessDateText();
  const [year, month] = monthString.split("-").map(Number);
  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  const lastDay = new Date(Date.UTC(year, month, 0));

  // Fetched once for the whole month, then filtered per day in memory.
  const [schedules, exceptions, appointments] = await Promise.all([
    prisma.doctorSchedule.findMany({
      where: {
        doctorId,
        isActive: true,
        effectiveFrom: { lte: lastDay },
        OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: firstDay } }],
      },
      orderBy: { startTime: "asc" },
    }),
    prisma.scheduleException.findMany({
      where: {
        doctorId,
        exceptionDate: { gte: firstDay, lte: lastDay },
      },
    }),
    prisma.appointment.findMany({
      where: {
        doctorId,
        appointmentDate: { gte: firstDay, lte: lastDay },
        status: { notIn: ["CANCELLED", "NO_SHOW", "REJECTED", "EXPIRED"] },
      },
      select: { appointmentDate: true, startTime: true, endTime: true, source: true, bookingPath: true },
    }),
  ]);

  const dateKey = (value) => value.toISOString().slice(0, 10);
  const groupByDate = (rows, field) =>
    rows.reduce((groups, row) => {
      const key = dateKey(row[field]);
      groups.set(key, [...(groups.get(key) ?? []), row]);
      return groups;
    }, new Map());

  const exceptionsByDate = groupByDate(exceptions, "exceptionDate");
  const appointmentsByDate = groupByDate(appointments, "appointmentDate");
  const monthDays = [];

  for (
    let day = new Date(firstDay);
    day <= lastDay;
    day.setUTCDate(day.getUTCDate() + 1)
  ) {
    const dateText = dateKey(day);

    if (dateText < currentDate) {
      continue;
    }

    const date = toDatabaseDate(dateText);
    const availability = computeDayAvailability({
      schedules: schedules.filter((schedule) =>
        scheduleAppliesOn(schedule, date),
      ),
      exceptions: exceptionsByDate.get(dateText) ?? [],
      appointments: appointmentsByDate.get(dateText) ?? [],
      date,
      dateString: dateText,
      currentDate,
    });

    monthDays.push({
      date: dateText,
      available: availability.slots.length > 0,
      slotCount: availability.slots.length,
      hasClinicSchedule: availability.hasClinicSchedule,
      methods: availability.methods,
      appointmentWindows: availability.appointmentWindows,
      appointmentTimes: availability.appointmentTimes,
      appointmentSlots: availability.appointmentSlots,
      bookingOpensAt: availability.bookingOpensAt,
      bookingStatus: availability.bookingStatus,
    });
  }

  return {
    doctor: toDoctorSummary(doctor),
    month: monthString,
    days: monthDays,
  };
}
