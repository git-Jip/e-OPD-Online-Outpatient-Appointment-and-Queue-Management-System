import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { toDatabaseDate } from "./doctorService.js";
import { cancelActiveQueueEntry } from "./queueService.js";

const cancellableStatuses = [
  "PENDING",
  "CONFIRMED",
  "CHECKED_IN",
  "IN_QUEUE",
];
const defaultAppointmentCancellationReason =
  "Appointment was cancelled by the doctor.";
const defaultDateCancellationReason = "Clinic schedule was cancelled.";
const dayOfWeekByIndex = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

function fullName(person) {
  return [
    person.firstName,
    person.middleName,
    person.lastName,
    person.suffix,
  ]
    .filter(Boolean)
    .join(" ");
}

function dateText(date) {
  return date.toISOString().slice(0, 10);
}

function serializeSchedule(schedule) {
  return {
    id: schedule.id,
    dayOfWeek: schedule.dayOfWeek,
    startTime: schedule.startTime,
    endTime: schedule.endTime,
    patientBookingOpensAt: schedule.patientBookingOpensAt,
    slotDurationMinutes: schedule.slotDurationMinutes,
    maxPatients: schedule.maxPatients,
    effectiveFrom: dateText(schedule.effectiveFrom),
    effectiveUntil: schedule.effectiveUntil
      ? dateText(schedule.effectiveUntil)
      : null,
    isActive: schedule.isActive,
  };
}

function serializeException(exception) {
  return {
    id: exception.id,
    exceptionDate: dateText(exception.exceptionDate),
    startTime: exception.startTime,
    endTime: exception.endTime,
    reason: exception.reason,
    type: exception.type,
  };
}

function serializeDoctorAppointment(appointment) {
  return {
    id: appointment.id,
    appointmentDate: dateText(appointment.appointmentDate),
    startTime: appointment.startTime,
    endTime: appointment.endTime,
    reasonForVisit: appointment.reasonForVisit,
    source: appointment.source,
    status: appointment.status,
    cancellationReason: appointment.cancellationReason,
    patient: {
      id: appointment.patient.id,
      name: fullName(appointment.patient),
      contactNumber: appointment.patient.contactNumber,
      email: appointment.patient.user.email,
    },
    queue: appointment.queue
      ? {
          id: appointment.queue.id,
          queueNumber: appointment.queue.queueNumber,
          status: appointment.queue.status,
        }
      : null,
  };
}

function serializeDoctorPatient(patient) {
  const latestAppointment = patient.appointments?.[0] ?? null;

  return {
    id: patient.id,
    name: fullName(patient),
    contactNumber: patient.contactNumber,
    email: patient.user.email,
    dateOfBirth: dateText(patient.dateOfBirth),
    addressLine: patient.addressLine,
    city: patient.city,
    province: patient.province,
    appointmentCount: patient._count?.appointments ?? 0,
    latestAppointment: latestAppointment
      ? {
          id: latestAppointment.id,
          appointmentDate: dateText(latestAppointment.appointmentDate),
          startTime: latestAppointment.startTime,
          status: latestAppointment.status,
          queue: latestAppointment.queue
            ? {
                queueNumber: latestAppointment.queue.queueNumber,
                status: latestAppointment.queue.status,
              }
            : null,
        }
      : null,
  };
}

function serializeDoctorProfile(doctor) {
  return {
    role: "DOCTOR",
    id: doctor.id,
    email: doctor.user.email,
    firstName: doctor.firstName,
    middleName: doctor.middleName ?? "",
    lastName: doctor.lastName,
    suffix: doctor.suffix ?? "",
    contactNumber: doctor.contactNumber,
    licenseNumber: doctor.licenseNumber,
    specialization: doctor.specialization,
    department: doctor.department,
    roomNumber: doctor.roomNumber ?? "",
    secretaryName: doctor.secretaryName ?? "",
    secretaryContactNumber: doctor.secretaryContactNumber ?? "",
    bio: doctor.bio ?? "",
    isAcceptingAppointments: doctor.isAcceptingAppointments,
    bookingMode: doctor.bookingMode,
  };
}

function serializeSecretaryProfile(secretary) {
  return {
    role: "DOCTOR_SECRETARY",
    id: secretary.id,
    email: secretary.user.email,
    firstName: secretary.firstName,
    middleName: secretary.middleName ?? "",
    lastName: secretary.lastName,
    suffix: secretary.suffix ?? "",
    contactNumber: secretary.contactNumber,
    employeeNumber: secretary.employeeNumber,
    position: secretary.position,
    isActive: secretary.isActive,
    assignedDoctor: {
      id: secretary.assignedDoctor.id,
      name: fullName(secretary.assignedDoctor),
      specialization: secretary.assignedDoctor.specialization,
      roomNumber: secretary.assignedDoctor.roomNumber,
    },
  };
}

function normalizeScheduleInput(input) {
  return {
    dayOfWeek: input.dayOfWeek,
    startTime: input.startTime,
    endTime: input.endTime,
    patientBookingOpensAt: input.patientBookingOpensAt,
    slotDurationMinutes: input.slotDurationMinutes,
    maxPatients: input.maxPatients,
    effectiveFrom: toDatabaseDate(input.effectiveFrom),
    effectiveUntil: input.effectiveUntil
      ? toDatabaseDate(input.effectiveUntil)
      : null,
    isActive: input.isActive ?? true,
  };
}

function periodOverlapsAppointment(appointment, startTime, endTime) {
  if (!startTime || !endTime) {
    return true;
  }

  return appointment.startTime < endTime && appointment.endTime > startTime;
}

export async function getDoctorModuleProfile(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      role: true,
      doctor: { include: { user: true } },
      doctorSecretary: {
        include: {
          user: true,
          assignedDoctor: true,
        },
      },
    },
  });

  if (!user) {
    throw new AppError("Account not found.", 404);
  }

  if (user.role.code === "DOCTOR" && user.doctor) {
    return serializeDoctorProfile(user.doctor);
  }

  if (user.role.code === "DOCTOR_SECRETARY" && user.doctorSecretary) {
    return serializeSecretaryProfile(user.doctorSecretary);
  }

  throw new AppError("Profile not found for this account.", 404);
}

export async function updateDoctorModuleProfile(userId, input) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: true, doctor: true, doctorSecretary: true },
  });

  if (!user) {
    throw new AppError("Account not found.", 404);
  }

  try {
    await prisma.$transaction(async (transaction) => {
      await transaction.user.update({
        where: { id: userId },
        data: { email: input.email },
      });

      if (user.role.code === "DOCTOR" && user.doctor) {
        await transaction.doctor.update({
          where: { id: user.doctor.id },
          data: {
            firstName: input.firstName,
            middleName: input.middleName || null,
            lastName: input.lastName,
            suffix: input.suffix || null,
            contactNumber: input.contactNumber,
            specialization: input.specialization,
            department: input.department,
            roomNumber: input.roomNumber || null,
            secretaryName: input.secretaryName || null,
            secretaryContactNumber: input.secretaryContactNumber || null,
            bio: input.bio || null,
            isAcceptingAppointments: input.isAcceptingAppointments,
            bookingMode: input.bookingMode,
          },
        });
        return;
      }

      if (user.role.code === "DOCTOR_SECRETARY" && user.doctorSecretary) {
        await transaction.doctorSecretary.update({
          where: { id: user.doctorSecretary.id },
          data: {
            firstName: input.firstName,
            middleName: input.middleName || null,
            lastName: input.lastName,
            suffix: input.suffix || null,
            contactNumber: input.contactNumber,
            position: input.position,
          },
        });
        return;
      }

      throw new AppError("Profile not found for this account.", 404);
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "That email, contact number, or profile detail is already in use.",
        409,
      );
    }

    throw error;
  }

  return getDoctorModuleProfile(userId);
}

export async function getDoctorForUser(userId) {
  const doctor = await prisma.doctor.findUnique({
    where: { userId },
  });

  if (doctor) {
    return doctor;
  }

  const secretary = await prisma.doctorSecretary.findUnique({
    where: { userId },
    include: { assignedDoctor: true },
  });

  if (!secretary?.isActive || !secretary.assignedDoctor) {
    throw new AppError("Doctor profile not found for this account.", 404);
  }

  return secretary.assignedDoctor;
}

async function ensureNoScheduleConflict(doctorId, input, excludedId) {
  if (!input.isActive) {
    return;
  }

  const conflict = await prisma.doctorSchedule.findFirst({
    where: {
      doctorId,
      id: excludedId ? { not: excludedId } : undefined,
      dayOfWeek: input.dayOfWeek,
      isActive: true,
      startTime: { lt: input.endTime },
      endTime: { gt: input.startTime },
      effectiveFrom: {
        lte: input.effectiveUntil ?? new Date("9999-12-31T00:00:00.000Z"),
      },
      OR: [
        { effectiveUntil: null },
        { effectiveUntil: { gte: input.effectiveFrom } },
      ],
    },
  });

  if (conflict) {
    throw new AppError(
      "This schedule overlaps another active schedule for the same day.",
      409,
    );
  }
}

export async function listDoctorSchedules(userId) {
  const doctor = await getDoctorForUser(userId);
  const schedules = await prisma.doctorSchedule.findMany({
    where: { doctorId: doctor.id },
    orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
  });

  return schedules.map(serializeSchedule);
}

export async function createDoctorSchedule(userId, rawInput) {
  const doctor = await getDoctorForUser(userId);
  const input = normalizeScheduleInput(rawInput);
  await ensureNoScheduleConflict(doctor.id, input);

  try {
    const schedule = await prisma.doctorSchedule.create({
      data: {
        doctorId: doctor.id,
        createdById: userId,
        ...input,
      },
    });
    return serializeSchedule(schedule);
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError("This schedule already exists.", 409);
    }
    throw error;
  }
}

export async function updateDoctorSchedule(userId, scheduleId, rawInput) {
  const doctor = await getDoctorForUser(userId);
  const existing = await prisma.doctorSchedule.findFirst({
    where: { id: scheduleId, doctorId: doctor.id },
  });

  if (!existing) {
    throw new AppError("Schedule not found.", 404);
  }

  const input = normalizeScheduleInput(rawInput);
  await ensureNoScheduleConflict(doctor.id, input, scheduleId);
  const schedule = await prisma.doctorSchedule.update({
    where: { id: scheduleId },
    data: input,
  });
  return serializeSchedule(schedule);
}

export async function deactivateDoctorSchedule(userId, scheduleId) {
  const doctor = await getDoctorForUser(userId);
  const schedule = await prisma.doctorSchedule.findFirst({
    where: { id: scheduleId, doctorId: doctor.id },
  });

  if (!schedule) {
    throw new AppError("Schedule not found.", 404);
  }

  const updated = await prisma.doctorSchedule.update({
    where: { id: scheduleId },
    data: { isActive: false },
  });
  return serializeSchedule(updated);
}

export async function listDoctorUnavailability(userId) {
  const doctor = await getDoctorForUser(userId);
  const exceptions = await prisma.scheduleException.findMany({
    where: { doctorId: doctor.id, type: "UNAVAILABLE" },
    orderBy: [{ exceptionDate: "desc" }, { startTime: "asc" }],
  });
  return exceptions.map(serializeException);
}

export async function addDoctorUnavailability(userId, input) {
  const doctor = await getDoctorForUser(userId);
  if (input.exceptionDate < getBusinessDateText()) {
    throw new AppError("Unavailable periods cannot be added in the past.", 400);
  }

  const exceptionDate = toDatabaseDate(input.exceptionDate);
  const startTime = input.startTime || null;
  const endTime = input.endTime || null;

  const duplicate = await prisma.scheduleException.findFirst({
    where: {
      doctorId: doctor.id,
      exceptionDate,
      type: "UNAVAILABLE",
      startTime,
      endTime,
    },
  });

  if (duplicate) {
    throw new AppError("This unavailable period already exists.", 409);
  }

  return prisma.$transaction(async (transaction) => {
    const exception = await transaction.scheduleException.create({
      data: {
        doctorId: doctor.id,
        exceptionDate,
        type: "UNAVAILABLE",
        startTime,
        endTime,
        reason: input.reason || null,
        createdById: userId,
      },
    });

    const possibleAppointments = await transaction.appointment.findMany({
      where: {
        doctorId: doctor.id,
        appointmentDate: exceptionDate,
        status: { in: cancellableStatuses },
      },
      select: {
        id: true,
        patientId: true,
        startTime: true,
        endTime: true,
      },
    });
    const affectedAppointments = possibleAppointments.filter((appointment) =>
      periodOverlapsAppointment(appointment, startTime, endTime),
    );
    const affectedIds = affectedAppointments.map(
      (appointment) => appointment.id,
    );
    const affectedPatientIds = affectedAppointments.map(
      (appointment) => appointment.patientId,
    );
    const patients =
      affectedPatientIds.length > 0
        ? await transaction.patient.findMany({
            where: { id: { in: affectedPatientIds } },
            select: { id: true, userId: true },
          })
        : [];
    const queues =
      affectedIds.length > 0
        ? await transaction.queue.findMany({
            where: { appointmentId: { in: affectedIds } },
            select: {
              id: true,
              appointmentId: true,
              status: true,
              queueSessionId: true,
              queueNumber: true,
            },
          })
        : [];
    const patientById = new Map(
      patients.map((patient) => [patient.id, patient]),
    );
    const queueByAppointmentId = new Map(
      queues.map((queue) => [queue.appointmentId, queue]),
    );
    const affected = affectedAppointments.map((appointment) => ({
      ...appointment,
      patient: patientById.get(appointment.patientId),
      queue: queueByAppointmentId.get(appointment.id) ?? null,
    }));

    for (const appointment of affected) {
      await transaction.appointment.update({
        where: { id: appointment.id },
        data: {
          status: "CANCELLED",
          cancellationReason:
            input.reason || "Doctor is unavailable at the scheduled time.",
          cancelledById: userId,
          cancelledAt: new Date(),
        },
      });

      await cancelActiveQueueEntry(transaction, appointment.queue);

      await transaction.notification.create({
        data: {
          userId: appointment.patient.userId,
          appointmentId: appointment.id,
          queueEntryId: appointment.queue?.id ?? null,
          type: "DOCTOR_CANCELLATION",
          channel: "IN_APP",
          status: "SENT",
          title: "Doctor schedule cancellation",
          message: `Your appointment on ${input.exceptionDate} at ${appointment.startTime} was cancelled because the doctor is unavailable.`,
          sentAt: new Date(),
        },
      });
    }

    return {
      exception: serializeException(exception),
      cancelledAppointments: affected.length,
    };
  });
}

export async function cancelDoctorAppointmentsByDate(userId, input) {
  const doctor = await getDoctorForUser(userId);
  if (input.appointmentDate < getBusinessDateText()) {
    throw new AppError("Appointments cannot be cancelled for a past date.", 400);
  }

  const appointmentDate = toDatabaseDate(input.appointmentDate);
  const reason = input.reason || defaultDateCancellationReason;
  if (input.scheduleId) {
    const schedule = await prisma.doctorSchedule.findFirst({
      where: { id: input.scheduleId, doctorId: doctor.id },
    });

    if (!schedule) {
      throw new AppError("Schedule not found.", 404);
    }

    const requestedDay = dayOfWeekByIndex[appointmentDate.getUTCDay()];
    if (requestedDay !== schedule.dayOfWeek) {
      throw new AppError(
        "Select a date that matches the weekly schedule day.",
        400,
      );
    }

    if (
      appointmentDate < schedule.effectiveFrom ||
      (schedule.effectiveUntil && appointmentDate > schedule.effectiveUntil)
    ) {
      throw new AppError(
        "Select a date within the weekly schedule coverage.",
        400,
      );
    }
  }

  const appointments = await prisma.appointment.findMany({
    where: {
      doctorId: doctor.id,
      appointmentDate,
      scheduleId: input.scheduleId,
      status: { in: cancellableStatuses },
    },
    include: {
      patient: {
        select: {
          userId: true,
        },
      },
      queue: true,
    },
    orderBy: [{ startTime: "asc" }],
  });

  if (appointments.length === 0) {
    return { cancelledAppointments: 0 };
  }

  await prisma.$transaction(async (transaction) => {
    for (const appointment of appointments) {
      await transaction.appointment.update({
        where: { id: appointment.id },
        data: {
          status: "CANCELLED",
          cancellationReason: reason,
          cancelledById: userId,
          cancelledAt: new Date(),
        },
      });

      await cancelActiveQueueEntry(transaction, appointment.queue);

      await transaction.notification.create({
        data: {
          userId: appointment.patient.userId,
          appointmentId: appointment.id,
          queueEntryId: appointment.queue?.id ?? null,
          type: "DOCTOR_CANCELLATION",
          channel: "IN_APP",
          status: "SENT",
          title: "Appointment cancelled by doctor",
          message: `Your appointment on ${input.appointmentDate} at ${appointment.startTime} was cancelled. Reason: ${reason}`,
          sentAt: new Date(),
        },
      });
    }
  });

  return { cancelledAppointments: appointments.length };
}

export async function removeDoctorUnavailability(userId, exceptionId) {
  const doctor = await getDoctorForUser(userId);
  const exception = await prisma.scheduleException.findFirst({
    where: {
      id: exceptionId,
      doctorId: doctor.id,
      type: "UNAVAILABLE",
    },
  });

  if (!exception) {
    throw new AppError("Unavailable period not found.", 404);
  }

  await prisma.scheduleException.delete({ where: { id: exceptionId } });
}

export async function listDoctorAppointments(userId, query) {
  const doctor = await getDoctorForUser(userId);
  const isHistoryView = query.view === "HISTORY";
  const appointments = await prisma.appointment.findMany({
    where: {
      doctorId: doctor.id,
      appointmentDate: isHistoryView
        ? { lt: toDatabaseDate(getBusinessDateText()) }
        : query.date
          ? toDatabaseDate(query.date)
          : undefined,
      status: query.status,
    },
    include: {
      patient: { include: { user: true } },
      queue: true,
    },
    orderBy: isHistoryView
      ? [{ appointmentDate: "desc" }, { startTime: "desc" }]
      : [{ appointmentDate: "asc" }, { startTime: "asc" }],
  });

  const summary = appointments.reduce(
    (counts, appointment) => {
      counts.total += 1;
      counts[appointment.status] = (counts[appointment.status] ?? 0) + 1;
      return counts;
    },
    { total: 0 },
  );

  return {
    appointments: appointments.map(serializeDoctorAppointment),
    summary,
  };
}

export async function listDoctorPatients(userId, query) {
  const doctor = await getDoctorForUser(userId);
  const search = query.search?.trim() ?? "";
  const patients = await prisma.patient.findMany({
    where: {
      appointments: { some: { doctorId: doctor.id } },
      OR: search
        ? [
            { firstName: { contains: search, mode: "insensitive" } },
            { lastName: { contains: search, mode: "insensitive" } },
            { contactNumber: { contains: search } },
            { user: { email: { contains: search, mode: "insensitive" } } },
          ]
        : undefined,
    },
    include: {
      user: true,
      appointments: {
        where: { doctorId: doctor.id },
        include: { queue: true },
        orderBy: [{ appointmentDate: "desc" }, { startTime: "desc" }],
        take: 1,
      },
      _count: {
        select: {
          appointments: { where: { doctorId: doctor.id } },
        },
      },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: search ? 50 : 200,
  });

  return patients.map(serializeDoctorPatient);
}

export async function cancelDoctorAppointment(
  userId,
  appointmentId,
  reason,
) {
  const doctor = await getDoctorForUser(userId);
  const cancellationReason = reason || defaultAppointmentCancellationReason;
  const appointment = await prisma.appointment.findFirst({
    where: { id: appointmentId, doctorId: doctor.id },
    include: {
      patient: { include: { user: true } },
      queue: true,
    },
  });

  if (!appointment) {
    throw new AppError("Appointment not found.", 404);
  }

  if (!cancellableStatuses.includes(appointment.status)) {
    throw new AppError(
      "This appointment can no longer be cancelled by the doctor.",
      409,
    );
  }

  await prisma.$transaction(async (transaction) => {
    await transaction.appointment.update({
      where: { id: appointment.id },
      data: {
        status: "CANCELLED",
        cancellationReason,
        cancelledById: userId,
        cancelledAt: new Date(),
      },
    });

    await cancelActiveQueueEntry(transaction, appointment.queue);

    await transaction.notification.create({
      data: {
        userId: appointment.patient.userId,
        appointmentId: appointment.id,
        queueEntryId: appointment.queue?.id ?? null,
        type: "DOCTOR_CANCELLATION",
        channel: "IN_APP",
        status: "SENT",
        title: "Appointment cancelled by doctor",
        message: `Your appointment on ${dateText(appointment.appointmentDate)} at ${appointment.startTime} was cancelled by your doctor. Reason: ${cancellationReason}`,
        sentAt: new Date(),
      },
    });
  });

  const updated = await prisma.appointment.findUniqueOrThrow({
    where: { id: appointment.id },
    include: {
      patient: { include: { user: true } },
      queue: true,
    },
  });
  return serializeDoctorAppointment(updated);
}
