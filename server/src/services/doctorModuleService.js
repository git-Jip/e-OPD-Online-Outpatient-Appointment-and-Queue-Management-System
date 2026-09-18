import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { toDatabaseDate } from "./doctorService.js";
import { assignQueueEntry, cancelActiveQueueEntry } from "./queueService.js";
import { expirePastAppointments } from "./appointmentExpiryService.js";
import { ensureConsultationCharge } from "./consultationBillingService.js";
import { autoCloseEndedQueueSessions } from "./queueSessionClosureService.js";

const cancellableStatuses = [
  "PENDING",
  "CONFIRMED",
  "CHECKED_IN",
  "IN_QUEUE",
];
const activeAppointmentWorklistStatuses = [
  "PENDING",
  "CONFIRMED",
  "CHECKED_IN",
  "IN_QUEUE",
  "IN_CONSULTATION",
];
const closedAppointmentStatuses = [
  "COMPLETED",
  "CANCELLED",
  "REJECTED",
  "NO_SHOW",
  "EXPIRED",
];
const queueAssignableStatuses = ["CONFIRMED", "CHECKED_IN"];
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

function appointmentWhen(appointment, date = appointment.appointmentDate) {
  const appointmentDate =
    typeof date === "string" ? date : dateText(date);
  return appointment.bookingPath === "SCHEDULE"
    ? appointmentDate
    : `${appointmentDate} at ${appointment.startTime}`;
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
    bookingPath: appointment.bookingPath,
    status: appointment.status,
    diagnosis: appointment.diagnosis,
    cancellationReason: appointment.cancellationReason,
    rejectionReason: appointment.rejectionReason,
    reviewedAt: appointment.reviewedAt?.toISOString() ?? null,
    confirmedAt: appointment.confirmedAt?.toISOString() ?? null,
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
          priority: appointment.queue.priorityRequest
            ? {
                id: appointment.queue.priorityRequest.id,
                category: appointment.queue.priorityRequest.category,
                status: appointment.queue.priorityRequest.status,
              }
            : null,
          session: appointment.queue.queueSession
            ? {
                id: appointment.queue.queueSession.id,
                status: appointment.queue.queueSession.status,
                currentlyServingNumber:
                  appointment.queue.queueSession.currentlyServingNumber,
              }
            : null,
        }
      : null,
  };
}

function serializeDoctorPatient(patient, completedAppointments = []) {
  const latestAppointment = patient.appointments?.[0] ?? null;
  const visitHistory = completedAppointments.map((appointment) => ({
    id: appointment.id,
    appointmentDate: dateText(appointment.appointmentDate),
    startTime: appointment.startTime,
    endTime: appointment.endTime,
    bookingPath: appointment.bookingPath,
    reasonForVisit: appointment.reasonForVisit,
    diagnosis: appointment.diagnosis,
    status: appointment.status,
    queue: appointment.queue
      ? {
          queueNumber: appointment.queue.queueNumber,
          status: appointment.queue.status,
        }
      : null,
  }));

  return {
    id: patient.id,
    name: fullName(patient),
    contactNumber: patient.contactNumber,
    email: patient.user.email,
    gender: patient.gender,
    dateOfBirth: dateText(patient.dateOfBirth),
    addressLine: patient.addressLine,
    city: patient.city,
    province: patient.province,
    postalCode: patient.postalCode,
    isExistingHospitalPatient: patient.isExistingHospitalPatient,
    hospitalPatientNumber: patient.hospitalPatientNumber,
    lastHospitalVisitDate: patient.lastHospitalVisitDate
      ? dateText(patient.lastHospitalVisitDate)
      : null,
    previousHospitalDoctor: patient.previousHospitalDoctor,
    appointmentCount: patient._count?.appointments ?? 0,
    visitHistory,
    latestAppointment: latestAppointment
      ? {
          id: latestAppointment.id,
          appointmentDate: dateText(latestAppointment.appointmentDate),
          startTime: latestAppointment.startTime,
          reasonForVisit: latestAppointment.reasonForVisit,
          diagnosis: latestAppointment.diagnosis,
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
      bookingMode: secretary.assignedDoctor.bookingMode,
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

export async function updateDoctorBookingMode(userId, bookingMode) {
  const doctor = await prisma.doctor.findUnique({
    where: { userId },
    select: { id: true },
  });

  if (!doctor) {
    throw new AppError("Doctor profile not found for this account.", 404);
  }

  const updatedDoctor = await prisma.doctor.update({
    where: { id: doctor.id },
    data: { bookingMode },
    select: { bookingMode: true },
  });

  return updatedDoctor.bookingMode;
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

export async function deleteDoctorSchedule(userId, scheduleId) {
  const doctor = await getDoctorForUser(userId);
  const schedule = await prisma.doctorSchedule.findFirst({
    where: { id: scheduleId, doctorId: doctor.id },
  });

  if (!schedule) {
    throw new AppError("Schedule not found.", 404);
  }

  const deleted = await prisma.doctorSchedule.delete({
    where: { id: scheduleId },
  });
  return serializeSchedule(deleted);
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
          message: `Your appointment on ${appointmentWhen(appointment, input.exceptionDate)} was cancelled because the doctor is unavailable.`,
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
          message: `Your appointment on ${appointmentWhen(appointment, input.appointmentDate)} was cancelled. Reason: ${reason}`,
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
  await expirePastAppointments({ doctorId: doctor.id });
  await autoCloseEndedQueueSessions({ doctorId: doctor.id });
  const currentDateText = getBusinessDateText();
  const isHistoryView = query.view === "HISTORY";
  const isRequestView = query.view === "REQUESTS";
  const isTodayView = query.view === "TODAY";
  if (isHistoryView && query.date && query.date >= currentDateText) {
    throw new AppError("Select a date before today for appointment history.", 400);
  }
  const statusFilter = isRequestView
    ? "PENDING"
    : query.status
      ? query.status
      : query.scope === "ACTIVE"
        ? { in: activeAppointmentWorklistStatuses }
        : undefined;
  const appointmentDate = isHistoryView
    ? query.date
      ? toDatabaseDate(query.date)
      : { lt: toDatabaseDate(currentDateText) }
    : isTodayView
      ? toDatabaseDate(currentDateText)
      : query.date
        ? toDatabaseDate(query.date)
        : undefined;
  const appointments = await prisma.appointment.findMany({
    where: {
      doctorId: doctor.id,
      appointmentDate,
      status: statusFilter,
    },
    include: {
      patient: { include: { user: true } },
      queue: { include: { priorityRequest: true, queueSession: true } },
    },
    orderBy: isRequestView || isTodayView
      ? [{ createdAt: "desc" }, { id: "desc" }]
      : isHistoryView || closedAppointmentStatuses.includes(query.status)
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

export async function reviewDoctorAppointment(userId, appointmentId, input) {
  const doctor = await getDoctorForUser(userId);
  await expirePastAppointments({ doctorId: doctor.id, appointmentId });
  const reviewer = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: { select: { code: true } } },
  });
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

  if (appointment.status !== "PENDING") {
    throw new AppError("Only pending appointment requests can be reviewed.", 409);
  }

  const reviewedAt = new Date();
  const nextStatus = input.status;
  const data = {
    status: nextStatus,
    reviewedById: userId,
    reviewedAt,
  };

  if (nextStatus === "CONFIRMED") {
    data.confirmedAt = reviewedAt;
    data.rejectionReason = null;
  }

  if (nextStatus === "REJECTED") {
    data.rejectionReason = input.rejectionReason || null;
  }

  await prisma.$transaction(async (transaction) => {
    await transaction.appointment.update({
      where: { id: appointment.id },
      data,
    });

    if (
      nextStatus === "CONFIRMED" &&
      reviewer?.role.code === "DOCTOR_SECRETARY" &&
      !appointment.queue &&
      dateText(appointment.appointmentDate) === getBusinessDateText()
    ) {
      await assignQueueEntry(transaction, userId, appointment, null);
    }

    await transaction.notification.create({
      data: {
        userId: appointment.patient.userId,
        appointmentId: appointment.id,
        type: "APPOINTMENT_UPDATED",
        channel: "IN_APP",
        status: "SENT",
        title:
          nextStatus === "CONFIRMED"
            ? "Appointment approved"
            : "Appointment request rejected",
        message:
          nextStatus === "CONFIRMED"
            ? `Your appointment on ${appointmentWhen(appointment)} was approved.`
            : `Your appointment request on ${appointmentWhen(appointment)} was rejected.${
                input.rejectionReason ? ` Reason: ${input.rejectionReason}` : ""
              }`,
        sentAt: reviewedAt,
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

export async function recordDoctorAppointmentDiagnosis(
  userId,
  appointmentId,
  input,
) {
  const doctor = await getDoctorForUser(userId);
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

  if (
    appointment.status !== "IN_CONSULTATION" ||
    appointment.queue?.status !== "SERVING"
  ) {
    throw new AppError(
      "Diagnosis can only be recorded for the patient currently being served.",
      409,
    );
  }

  const updated = await prisma.$transaction(async (transaction) => {
    const savedAppointment = await transaction.appointment.update({
      where: { id: appointment.id },
      data: { diagnosis: input.diagnosis },
      include: {
        patient: { include: { user: true } },
        queue: true,
      },
    });

    if (savedAppointment.status === "COMPLETED") {
      await ensureConsultationCharge(transaction, userId, savedAppointment.id);
    }

    await transaction.auditTrail.create({
      data: {
        actorUserId: userId,
        action: "APPOINTMENT_DIAGNOSIS_RECORDED",
        entityType: "APPOINTMENT",
        entityId: appointment.id,
        newValues: {
          appointmentId: appointment.id,
          doctorId: doctor.id,
        },
      },
    });

    return savedAppointment;
  });

  return serializeDoctorAppointment(updated);
}

export async function assignSecretaryAppointmentToQueue(userId, appointmentId) {
  const reviewer = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: { select: { code: true } } },
  });

  if (reviewer?.role.code !== "DOCTOR_SECRETARY") {
    throw new AppError("Only the doctor's secretary can assign queue numbers.", 403);
  }

  const doctor = await getDoctorForUser(userId);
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

  if (appointment.queue) {
    return serializeDoctorAppointment(appointment);
  }

  if (!["CONFIRMED", "CHECKED_IN"].includes(appointment.status)) {
    throw new AppError(
      "Only confirmed appointments can be assigned to the queue.",
      409,
    );
  }

  if (dateText(appointment.appointmentDate) !== getBusinessDateText()) {
    throw new AppError(
      "Queue numbers can only be assigned on the appointment date.",
      409,
    );
  }

  let queue;
  try {
    queue = await prisma.$transaction((transaction) =>
      assignQueueEntry(transaction, userId, appointment, null),
    );
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError("This appointment already has a queue number.", 409);
    }
    throw error;
  }

  await prisma.auditTrail.create({
    data: {
      actorUserId: userId,
      action: "QUEUE_NUMBER_ASSIGNED",
      entityType: "QUEUE",
      entityId: queue.id,
      newValues: {
        appointmentId,
        queueNumber: queue.queueNumber,
        doctorId: doctor.id,
      },
    },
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

export async function autoAssignSecretaryQueueNumbers(userId, input) {
  const reviewer = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: { select: { code: true } } },
  });

  if (reviewer?.role.code !== "DOCTOR_SECRETARY") {
    throw new AppError("Only the doctor's secretary can assign queue numbers.", 403);
  }

  if (input.date !== getBusinessDateText()) {
    throw new AppError(
      "Queue numbers can only be assigned on the appointment date.",
      409,
    );
  }

  const doctor = await getDoctorForUser(userId);
  const appointmentDate = toDatabaseDate(input.date);
  const readyAppointments = await prisma.appointment.findMany({
    where: {
      doctorId: doctor.id,
      appointmentDate,
      status: { in: queueAssignableStatuses },
      queue: { is: null },
    },
    orderBy: [{ startTime: "asc" }, { createdAt: "asc" }],
  });

  if (readyAppointments.length === 0) {
    return { assignedAppointments: [] };
  }

  let assignedAppointmentIds;
  try {
    assignedAppointmentIds = await prisma.$transaction(async (transaction) => {
      const ids = [];

      for (const appointment of readyAppointments) {
        const freshAppointment = await transaction.appointment.findFirst({
          where: {
            id: appointment.id,
            doctorId: doctor.id,
            appointmentDate,
            status: { in: queueAssignableStatuses },
            queue: { is: null },
          },
        });

        if (!freshAppointment) {
          continue;
        }

        const queue = await assignQueueEntry(
          transaction,
          userId,
          freshAppointment,
          null,
        );
        ids.push(freshAppointment.id);

        await transaction.auditTrail.create({
          data: {
            actorUserId: userId,
            action: "QUEUE_NUMBER_AUTO_ASSIGNED",
            entityType: "QUEUE",
            entityId: queue.id,
            newValues: {
              appointmentId: freshAppointment.id,
              queueNumber: queue.queueNumber,
              doctorId: doctor.id,
            },
          },
        });
      }

      return ids;
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError("One or more appointments already have queue numbers.", 409);
    }
    throw error;
  }

  const assignedAppointments =
    assignedAppointmentIds.length > 0
      ? await prisma.appointment.findMany({
          where: { id: { in: assignedAppointmentIds } },
          include: {
            patient: { include: { user: true } },
            queue: { include: { priorityRequest: true, queueSession: true } },
          },
          orderBy: [{ startTime: "asc" }, { createdAt: "asc" }],
        })
      : [];

  return {
    assignedAppointments: assignedAppointments.map(serializeDoctorAppointment),
  };
}

export async function updateSecretaryQueueEntryStatus(
  userId,
  queueId,
  status,
) {
  const doctor = await getDoctorForUser(userId);
  const queue = await prisma.queue.findFirst({
    where: {
      id: queueId,
      queueSession: { doctorId: doctor.id },
    },
    include: {
      patient: true,
      appointment: true,
      queueSession: true,
    },
  });

  if (!queue) {
    throw new AppError("Queue entry not found.", 404);
  }

  if (queue.queueSession.status === "CLOSED") {
    throw new AppError("A closed queue session cannot be changed.", 409);
  }

  if (status === "CALLED" && queue.queueSession.status !== "OPEN") {
    throw new AppError("Resume the queue session before calling a patient.", 409);
  }

  const transitions = {
    WAITING: ["CALLED", "SKIPPED", "CANCELLED"],
    CALLED: ["SERVING", "SKIPPED", "CANCELLED"],
    SERVING: ["COMPLETED", "CANCELLED"],
    SKIPPED: ["CALLED", "CANCELLED"],
  };
  if (!(transitions[queue.status] ?? []).includes(status)) {
    throw new AppError(
      `Queue status cannot change from ${queue.status} to ${status}.`,
      409,
    );
  }

  const queueData = { status };
  const appointmentData = {};
  if (status === "CALLED") {
    queueData.calledAt = new Date();
    appointmentData.status = "IN_QUEUE";
  }
  if (status === "SERVING") {
    queueData.serviceStartedAt = new Date();
    appointmentData.status = "IN_CONSULTATION";
  }
  if (status === "COMPLETED") {
    if (!queue.appointment?.diagnosis?.trim()) {
      throw new AppError(
        "The doctor must record a diagnosis before the appointment can be completed.",
        409,
      );
    }
    queueData.completedAt = new Date();
    appointmentData.status = "COMPLETED";
    appointmentData.completedAt = new Date();
  }
  if (status === "SKIPPED") {
    queueData.skippedAt = new Date();
    appointmentData.status = "NO_SHOW";
  }
  if (status === "CANCELLED") {
    appointmentData.status = "CANCELLED";
    appointmentData.cancelledAt = new Date();
    appointmentData.cancelledById = userId;
    appointmentData.cancellationReason =
      "Cancelled by the doctor's secretary from queue.";
  }

  try {
    await prisma.$transaction(
      async (transaction) => {
        if (["CALLED", "SERVING"].includes(status)) {
          const activeEntry = await transaction.queue.findFirst({
            where: {
              queueSessionId: queue.queueSessionId,
              id: { not: queue.id },
              status: { in: ["CALLED", "SERVING"] },
            },
            select: { queueNumber: true },
          });

          if (activeEntry) {
            throw new AppError(
              `Finish queue number ${activeEntry.queueNumber} before calling another patient.`,
              409,
            );
          }
        }

        await transaction.queue.update({
          where: { id: queueId },
          data: queueData,
        });

        if (queue.appointment && Object.keys(appointmentData).length > 0) {
          await transaction.appointment.update({
            where: { id: queue.appointment.id },
            data: appointmentData,
          });
          if (appointmentData.status === "COMPLETED") {
            await ensureConsultationCharge(
              transaction,
              userId,
              queue.appointment.id,
            );
          }
        }

        if (["CALLED", "SERVING"].includes(status)) {
          await transaction.queueSession.update({
            where: { id: queue.queueSessionId },
            data: { currentlyServingNumber: queue.queueNumber },
          });
        } else if (
          ["COMPLETED", "SKIPPED", "CANCELLED"].includes(status) &&
          queue.queueSession.currentlyServingNumber === queue.queueNumber
        ) {
          await transaction.queueSession.update({
            where: { id: queue.queueSessionId },
            data: { currentlyServingNumber: null },
          });
        }

        await transaction.notification.create({
          data: {
            userId: queue.patient.userId,
            appointmentId: queue.appointmentId,
            queueEntryId: queue.id,
            type: "QUEUE_UPDATE",
            channel: "IN_APP",
            status: "SENT",
            title: "Queue status updated",
            message: `Queue number ${queue.queueNumber} is now ${status.toLowerCase()}.`,
            sentAt: new Date(),
          },
        });

        await transaction.auditTrail.create({
          data: {
            actorUserId: userId,
            action: "QUEUE_STATUS_CHANGED",
            entityType: "QUEUE",
            entityId: queueId,
            newValues: {
              from: queue.status,
              to: status,
              doctorId: doctor.id,
            },
          },
        });
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    if (error.code === "P2034") {
      throw new AppError(
        "The queue changed while it was being updated. Refresh the queue.",
        409,
      );
    }
    throw error;
  }

  const updated = await prisma.queue.findUniqueOrThrow({
    where: { id: queueId },
    include: {
      patient: true,
      appointment: true,
      priorityRequest: true,
    },
  });

  return {
    id: updated.id,
    queueNumber: updated.queueNumber,
    status: updated.status,
  };
}

export async function updateSecretaryQueueSessionStatus(
  userId,
  sessionId,
  status,
) {
  const doctor = await getDoctorForUser(userId);
  const session = await prisma.queueSession.findFirst({
    where: { id: sessionId, doctorId: doctor.id },
  });
  if (!session) {
    throw new AppError("Queue session not found.", 404);
  }
  if (session.status === "CLOSED") {
    throw new AppError("A closed queue session cannot be reopened.", 409);
  }
  if (!["OPEN", "PAUSED"].includes(status)) {
    throw new AppError(
      "Queue sessions close automatically after clinic hours.",
      409,
    );
  }

  const updated = await prisma.queueSession.update({
    where: { id: sessionId },
    data: { status },
  });
  await prisma.auditTrail.create({
    data: {
      actorUserId: userId,
      action: "QUEUE_SESSION_STATUS_CHANGED",
      entityType: "QUEUE_SESSION",
      entityId: sessionId,
      newValues: { from: session.status, to: status, doctorId: doctor.id },
    },
  });
  return { id: updated.id, status: updated.status };
}

const priorityCategoryLabels = {
  SENIOR_CITIZEN: "senior citizen",
  PERSON_WITH_DISABILITY: "person with disability",
  PREGNANT: "pregnancy",
};

function serializeSecretaryPriority(request) {
  return {
    id: request.id,
    category: request.category,
    status: request.status,
    requestedAt: request.requestedAt.toISOString(),
    verificationNote: request.verificationNote,
    verifiedAt: request.verifiedAt?.toISOString() ?? null,
    patient: {
      id: request.patient.id,
      name: fullName(request.patient),
      contactNumber: request.patient.contactNumber,
    },
    queue: request.queue
      ? {
          id: request.queue.id,
          queueNumber: request.queue.queueNumber,
          status: request.queue.status,
          queueDate: dateText(request.queue.queueSession.queueDate),
          doctor: {
            id: request.queue.queueSession.doctor.id,
            name: fullName(request.queue.queueSession.doctor),
          },
        }
      : null,
  };
}

export async function createSecretaryPriorityRequest(userId, input) {
  const doctor = await getDoctorForUser(userId);
  const queue = await prisma.queue.findFirst({
    where: {
      id: input.queueEntryId,
      queueSession: { doctorId: doctor.id },
    },
    include: { priorityRequest: true },
  });
  if (!queue) {
    throw new AppError("Queue entry not found.", 404);
  }
  if (queue.priorityRequest) {
    throw new AppError("This queue entry already has a priority request.", 409);
  }
  if (!["WAITING", "CALLED"].includes(queue.status)) {
    throw new AppError(
      "Priority can only be requested for a waiting or called patient.",
      409,
    );
  }

  const request = await prisma.priorityRequest.create({
    data: {
      patientId: queue.patientId,
      appointmentId: queue.appointmentId,
      queueEntryId: queue.id,
      category: input.category,
    },
  });
  await prisma.auditTrail.create({
    data: {
      actorUserId: userId,
      action: "PRIORITY_REQUEST_CREATED",
      entityType: "PRIORITY_REQUEST",
      entityId: request.id,
      newValues: { category: request.category, status: request.status },
    },
  });
  return request;
}

export async function listSecretaryPriorityRequests(userId, query) {
  const doctor = await getDoctorForUser(userId);
  const requests = await prisma.priorityRequest.findMany({
    where: {
      status: query.status,
      queue: {
        queueSession: {
          doctorId: doctor.id,
          queueDate: query.date ? toDatabaseDate(query.date) : undefined,
        },
      },
    },
    include: {
      patient: true,
      queue: {
        include: {
          queueSession: { include: { doctor: true } },
        },
      },
    },
    orderBy: { requestedAt: "desc" },
    take: 200,
  });
  return requests.map(serializeSecretaryPriority);
}

export async function verifySecretaryPriorityRequest(
  userId,
  requestId,
  input,
) {
  const doctor = await getDoctorForUser(userId);
  const existing = await prisma.priorityRequest.findFirst({
    where: {
      id: requestId,
      queue: { queueSession: { doctorId: doctor.id } },
    },
    include: { patient: true },
  });
  if (!existing) {
    throw new AppError("Priority request not found.", 404);
  }
  if (existing.status !== "PENDING") {
    throw new AppError("This priority request has already been reviewed.", 409);
  }

  const isApproved = input.status === "APPROVED";
  const categoryLabel = priorityCategoryLabels[existing.category];
  const note = input.verificationNote?.trim() || null;
  const title = isApproved ? "Priority approved" : "Priority not approved";
  const message = isApproved
    ? `Your ${categoryLabel} priority was verified. You are now placed ahead of regular waiting patients.`
    : `Your ${categoryLabel} priority could not be verified${note ? `: ${note}` : "."}`;

  const updated = await prisma.$transaction(async (transaction) => {
    const request = await transaction.priorityRequest.update({
      where: { id: requestId },
      data: {
        status: input.status,
        verificationNote: note,
        verifiedById: userId,
        verifiedAt: new Date(),
      },
    });
    await transaction.auditTrail.create({
      data: {
        actorUserId: userId,
        action: "PRIORITY_REQUEST_VERIFIED",
        entityType: "PRIORITY_REQUEST",
        entityId: requestId,
        newValues: {
          category: existing.category,
          status: input.status,
          note,
          doctorId: doctor.id,
        },
      },
    });
    await transaction.notification.create({
      data: {
        userId: existing.patient.userId,
        appointmentId: existing.appointmentId,
        queueEntryId: existing.queueEntryId,
        type: "QUEUE_UPDATE",
        channel: "IN_APP",
        status: "SENT",
        title,
        message,
        sentAt: new Date(),
      },
    });
    return request;
  });
  return {
    id: updated.id,
    status: updated.status,
    verificationNote: updated.verificationNote,
  };
}

export async function notifySecretaryQueueEntry(userId, queueId, noticeType) {
  const doctor = await getDoctorForUser(userId);
  const queue = await prisma.queue.findFirst({
    where: {
      id: queueId,
      queueSession: { doctorId: doctor.id },
    },
    include: {
      patient: true,
      appointment: true,
      queueSession: true,
    },
  });

  if (!queue) {
    throw new AppError("Queue entry not found.", 404);
  }

  if (["COMPLETED", "CANCELLED"].includes(queue.status)) {
    throw new AppError("Completed or cancelled queue entries cannot be notified.", 409);
  }

  const isNearNotice = noticeType === "NEAR";
  const title = isNearNotice ? "Your turn is near" : "It is your turn";
  const message = isNearNotice
    ? `Queue number ${queue.queueNumber} is third in line. Please be ready near the clinic.`
    : `Queue number ${queue.queueNumber} is being called. Please proceed to the clinic.`;

  await prisma.$transaction(async (transaction) => {
    await transaction.notification.create({
      data: {
        userId: queue.patient.userId,
        appointmentId: queue.appointmentId,
        queueEntryId: queue.id,
        type: "QUEUE_UPDATE",
        channel: "IN_APP",
        status: "SENT",
        title,
        message,
        sentAt: new Date(),
      },
    });

    await transaction.auditTrail.create({
      data: {
        actorUserId: userId,
        action: isNearNotice ? "QUEUE_NEAR_NOTICE_SENT" : "QUEUE_TURN_NOTICE_SENT",
        entityType: "QUEUE",
        entityId: queueId,
        newValues: {
          noticeType,
          queueNumber: queue.queueNumber,
          doctorId: doctor.id,
        },
      },
    });
  });

  return {
    id: queue.id,
    queueNumber: queue.queueNumber,
    status: queue.status,
    noticeType,
  };
}

export async function listDoctorPatients(userId, query) {
  const doctor = await getDoctorForUser(userId);
  const search = query.search?.trim() ?? "";
  const completedOnly = query.records === "COMPLETED";
  const appointmentScope = {
    doctorId: doctor.id,
    ...(completedOnly ? { status: "COMPLETED" } : {}),
  };
  const patients = await prisma.patient.findMany({
    where: {
      appointments: { some: appointmentScope },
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
        where: appointmentScope,
        include: { queue: true },
        orderBy: [{ appointmentDate: "desc" }, { startTime: "desc" }],
        take: 1,
      },
      _count: {
        select: {
          appointments: { where: appointmentScope },
        },
      },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: search ? 50 : 200,
  });

  const completedAppointments = patients.length
    ? await prisma.appointment.findMany({
        where: {
          doctorId: doctor.id,
          patientId: { in: patients.map((patient) => patient.id) },
          status: "COMPLETED",
        },
        include: { queue: true },
        orderBy: [{ appointmentDate: "desc" }, { startTime: "desc" }],
      })
    : [];
  const completedByPatient = new Map();

  for (const appointment of completedAppointments) {
    const patientVisits = completedByPatient.get(appointment.patientId) ?? [];
    patientVisits.push(appointment);
    completedByPatient.set(appointment.patientId, patientVisits);
  }

  return patients.map((patient) =>
    serializeDoctorPatient(patient, completedByPatient.get(patient.id) ?? []),
  );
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
        message: `Your appointment on ${appointmentWhen(appointment)} was cancelled by your doctor. Reason: ${cancellationReason}`,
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
