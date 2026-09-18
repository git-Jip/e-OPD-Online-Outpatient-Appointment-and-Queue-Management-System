import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import {
  getBusinessDateText,
  getBusinessTimeText,
} from "../common/utils/date.js";
import {
  getDoctorAvailability,
  toDatabaseDate,
} from "./doctorService.js";
import { expirePastAppointments } from "./appointmentExpiryService.js";
import { getPatientForUser } from "./patientService.js";
import { assignQueueEntry, cancelActiveQueueEntry } from "./queueService.js";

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

function supportsScheduleBooking(doctor) {
  return ["BY_SCHEDULE", "BOTH"].includes(doctor.bookingMode);
}

function supportsAppointmentBooking(doctor) {
  return ["BY_APPOINTMENT", "BOTH"].includes(doctor.bookingMode);
}

function serializeAppointment(appointment) {
  return {
    id: appointment.id,
    appointmentDate: appointment.appointmentDate.toISOString().slice(0, 10),
    startTime: appointment.startTime,
    endTime: appointment.endTime,
    reasonForVisit: appointment.reasonForVisit,
    diagnosis: appointment.diagnosis,
    status: appointment.status,
    source: appointment.source,
    bookingPath: appointment.bookingPath,
    cancellationReason: appointment.cancellationReason,
    rejectionReason: appointment.rejectionReason,
    createdAt: appointment.createdAt.toISOString(),
    updatedAt: appointment.updatedAt.toISOString(),
    cancelledAt: appointment.cancelledAt?.toISOString() ?? null,
    reviewedAt: appointment.reviewedAt?.toISOString() ?? null,
    confirmedAt: appointment.confirmedAt?.toISOString() ?? null,
    completedAt: appointment.completedAt?.toISOString() ?? null,
    queue: appointment.queue
      ? {
          id: appointment.queue.id,
          queueNumber: appointment.queue.queueNumber,
          status: appointment.queue.status,
        }
      : null,
    doctor: {
      id: appointment.doctor.id,
      name: [
        appointment.doctor.firstName,
        appointment.doctor.middleName,
        appointment.doctor.lastName,
        appointment.doctor.suffix,
      ]
        .filter(Boolean)
        .join(" "),
      specialization: appointment.doctor.specialization,
      roomNumber: appointment.doctor.roomNumber,
    },
  };
}

export async function listPatientAppointments(userId) {
  const patient = await getPatientForUser(userId);
  await expirePastAppointments({ patientId: patient.id });
  const appointments = await prisma.appointment.findMany({
    where: { patientId: patient.id },
    include: { doctor: true, queue: true },
    orderBy: [
      { createdAt: "desc" },
      { appointmentDate: "desc" },
      { startTime: "desc" },
    ],
  });

  return appointments.map(serializeAppointment);
}

export async function bookPatientAppointment(userId, input) {
  const patient = await getPatientForUser(userId);
  const appointmentDate = toDatabaseDate(input.appointmentDate);

  if (input.appointmentDate < getBusinessDateText()) {
    throw new AppError("Appointments cannot be booked in the past.", 400);
  }

  const doctor = await prisma.doctor.findFirst({
    where: {
      id: input.doctorId,
      isAcceptingAppointments: true,
      user: { status: "ACTIVE" },
    },
  });
  if (!doctor) {
    throw new AppError("This doctor is not accepting appointments.", 404);
  }

  const bookingPath =
    input.bookingPath ??
    (doctor.bookingMode === "BY_APPOINTMENT" ? "APPOINTMENT" : "SCHEDULE");
  const joinsClinicQueueImmediately = bookingPath === "SCHEDULE";

  if (bookingPath === "SCHEDULE" && !supportsScheduleBooking(doctor)) {
    throw new AppError("This doctor does not accept schedule bookings.", 409);
  }

  if (bookingPath === "APPOINTMENT" && !supportsAppointmentBooking(doctor)) {
    throw new AppError("This doctor does not accept appointment requests.", 409);
  }

  if (
    bookingPath === "SCHEDULE" &&
    input.appointmentDate !== getBusinessDateText()
  ) {
    throw new AppError(
      "Patient booking opens on the clinic day only.",
      409,
    );
  }

  const slot =
    bookingPath === "SCHEDULE"
      ? await getDoctorAvailability(input.doctorId, input.appointmentDate).then(
          (availability) => {
            const availableSlot = availability.slots[0];

            if (!availableSlot) {
              throw new AppError(
                availability.bookingStatus === "NOT_OPEN"
                  ? `Patient booking opens at ${availability.bookingOpensAt}.`
                  : "Today's clinic list is already full or unavailable.",
                409,
              );
            }

            return availableSlot;
          },
        )
      : input.startTime
        ? {
            scheduleId: null,
            startTime: input.startTime,
            endTime: minutesToTime(timeToMinutes(input.startTime) + 30),
          }
        : (() => {
            throw new AppError("Select a preferred appointment time.", 400);
          })();

  if (bookingPath === "APPOINTMENT" && slot.endTime > "23:59") {
    throw new AppError("Select an appointment time before 11:30 PM.", 400);
  }

  if (
    bookingPath === "APPOINTMENT" &&
    input.appointmentDate === getBusinessDateText() &&
    input.startTime <= getBusinessTimeText()
  ) {
    throw new AppError("Select a future appointment time.", 400);
  }

  try {
    let appointmentId;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        appointmentId = await prisma.$transaction(
          async (transaction) => {
            if (bookingPath === "SCHEDULE") {
              const existingScheduleBooking =
                await transaction.appointment.findFirst({
                  where: {
                    patientId: patient.id,
                    doctorId: input.doctorId,
                    appointmentDate,
                    status: {
                      notIn: [
                        "CANCELLED",
                        "NO_SHOW",
                        "REJECTED",
                        "EXPIRED",
                      ],
                    },
                  },
                  select: { id: true },
                });

              if (existingScheduleBooking) {
                throw new AppError(
                  "You already joined this doctor's clinic list for today.",
                  409,
                );
              }
            }

            const schedule = slot.scheduleId
              ? await transaction.doctorSchedule.findFirst({
                  where: {
                    id: slot.scheduleId,
                    doctorId: input.doctorId,
                    isActive: true,
                  },
                  select: { maxPatients: true },
                })
              : null;
            if (slot.scheduleId && !schedule) {
              throw new AppError(
                "The selected appointment slot is no longer available.",
                409,
              );
            }

            const unavailablePeriods =
              await transaction.scheduleException.count({
                where: {
                  doctorId: input.doctorId,
                  exceptionDate: appointmentDate,
                  type: "UNAVAILABLE",
                  OR: [
                    { startTime: null, endTime: null },
                    {
                      startTime: { lt: slot.endTime },
                      endTime: { gt: slot.startTime },
                    },
                  ],
                },
              });
            if (unavailablePeriods > 0) {
              throw new AppError(
                "The selected appointment slot is no longer available.",
                409,
              );
            }

            const bookedCount = await transaction.appointment.count({
              where: {
                doctorId: input.doctorId,
                appointmentDate,
                startTime: slot.startTime,
                status: {
                  notIn: ["CANCELLED", "NO_SHOW", "REJECTED", "EXPIRED"],
                },
              },
            });
            if (bookedCount >= (schedule?.maxPatients ?? 1)) {
              throw new AppError(
                "The selected appointment slot is no longer available.",
                409,
              );
            }

            const createdAppointment = await transaction.appointment.create({
              data: {
                patientId: patient.id,
                doctorId: input.doctorId,
                scheduleId: slot.scheduleId,
                appointmentDate,
                startTime: slot.startTime,
                endTime: slot.endTime,
                reasonForVisit: input.reasonForVisit,
                source: "ONLINE",
                bookingPath,
                status: joinsClinicQueueImmediately ? "CONFIRMED" : "PENDING",
                bookedById: userId,
                confirmedAt: joinsClinicQueueImmediately ? new Date() : null,
              },
            });

            if (joinsClinicQueueImmediately) {
              const queue = await assignQueueEntry(
                transaction,
                userId,
                createdAppointment,
                null,
              );
              await transaction.auditTrail.create({
                data: {
                  actorUserId: userId,
                  action: "PATIENT_CLINIC_QUEUE_JOINED",
                  entityType: "QUEUE",
                  entityId: queue.id,
                  newValues: {
                    appointmentId: createdAppointment.id,
                    queueNumber: queue.queueNumber,
                    doctorId: createdAppointment.doctorId,
                  },
                },
              });
            } else {
              await transaction.notification.create({
                data: {
                  userId,
                  appointmentId: createdAppointment.id,
                  type: "APPOINTMENT_CONFIRMATION",
                  channel: "IN_APP",
                  status: "SENT",
                  title: "Appointment request received",
                  message: `Your appointment request for ${input.appointmentDate} at ${slot.startTime} has been received and is waiting for approval.`,
                  sentAt: new Date(),
                },
              });
            }

            return createdAppointment.id;
          },
          { isolationLevel: "Serializable" },
        );
        break;
      } catch (transactionError) {
        if (transactionError.code === "P2034" && attempt < 2) {
          continue;
        }
        throw transactionError;
      }
    }

    const appointment = await prisma.appointment.findUniqueOrThrow({
      where: { id: appointmentId },
      include: { doctor: true, queue: true },
    });
    return serializeAppointment(appointment);
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "You already have an appointment with this doctor at that time.",
        409,
      );
    }
    if (error.code === "P2034") {
      throw new AppError(
        "The appointment list changed while booking. Please try again.",
        409,
      );
    }

    throw error;
  }
}

export async function cancelPatientAppointment(userId, appointmentId, reason) {
  const patient = await getPatientForUser(userId);
  await expirePastAppointments({ patientId: patient.id, appointmentId });
  const appointment = await prisma.appointment.findFirst({
    where: { id: appointmentId, patientId: patient.id },
    include: { doctor: true, queue: true },
  });

  if (!appointment) {
    throw new AppError("Appointment not found.", 404);
  }

  if (!["PENDING", "CONFIRMED", "IN_QUEUE"].includes(appointment.status)) {
    throw new AppError(
      "Only pending, confirmed, or waiting queue appointments can be cancelled.",
      409,
    );
  }

  if (
    appointment.queue &&
    ["CALLED", "SERVING"].includes(appointment.queue.status)
  ) {
    throw new AppError(
      "This appointment is already being called or served. Contact OPD staff for assistance.",
      409,
    );
  }

  await prisma.$transaction(async (transaction) => {
    await transaction.appointment.update({
      where: { id: appointment.id },
      data: {
        status: "CANCELLED",
        cancellationReason: reason || null,
        cancelledById: userId,
        cancelledAt: new Date(),
      },
    });

    await transaction.notification.create({
      data: {
        userId,
        appointmentId: appointment.id,
        type: "APPOINTMENT_CANCELLED",
        channel: "IN_APP",
        status: "SENT",
        title: "Appointment cancelled",
        message: "Your appointment was cancelled successfully.",
        sentAt: new Date(),
      },
    });

    await cancelActiveQueueEntry(transaction, appointment.queue);
  });

  const updatedAppointment = await prisma.appointment.findUniqueOrThrow({
    where: { id: appointment.id },
    include: { doctor: true, queue: true },
  });
  return serializeAppointment(updatedAppointment);
}
