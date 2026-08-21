import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText } from "../common/utils/date.js";
import {
  getDoctorAvailability,
  toDatabaseDate,
} from "./doctorService.js";
import { getPatientForUser } from "./patientService.js";
import { assignQueueEntry, cancelActiveQueueEntry } from "./queueService.js";

function serializeAppointment(appointment) {
  return {
    id: appointment.id,
    appointmentDate: appointment.appointmentDate.toISOString().slice(0, 10),
    startTime: appointment.startTime,
    endTime: appointment.endTime,
    reasonForVisit: appointment.reasonForVisit,
    status: appointment.status,
    source: appointment.source,
    cancellationReason: appointment.cancellationReason,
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
  const appointments = await prisma.appointment.findMany({
    where: { patientId: patient.id },
    include: { doctor: true, queue: true },
    orderBy: [{ appointmentDate: "desc" }, { startTime: "desc" }],
  });

  return appointments.map(serializeAppointment);
}

export async function bookPatientAppointment(userId, input) {
  const patient = await getPatientForUser(userId);
  const appointmentDate = toDatabaseDate(input.appointmentDate);

  if (input.appointmentDate < getBusinessDateText()) {
    throw new AppError("Appointments cannot be booked in the past.", 400);
  }

  if (input.appointmentDate !== getBusinessDateText()) {
    throw new AppError(
      "Patient booking opens on the clinic day only.",
      409,
    );
  }

  const availability = await getDoctorAvailability(
    input.doctorId,
    input.appointmentDate,
  );
  const slot = availability.slots.find(
    (availableSlot) => availableSlot.startTime === input.startTime,
  );

  if (!slot) {
    throw new AppError(
      availability.bookingStatus === "NOT_OPEN"
        ? `Patient booking opens at ${availability.bookingOpensAt}.`
        : "The selected appointment slot is no longer available.",
      409,
    );
  }

  try {
    const appointmentId = await prisma.$transaction(
      async (transaction) => {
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

        const unavailablePeriods = await transaction.scheduleException.count({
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
            status: { notIn: ["CANCELLED", "NO_SHOW"] },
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
            status: "PENDING",
            bookedById: userId,
          },
        });

        const queue = await assignQueueEntry(
          transaction,
          userId,
          createdAppointment,
          null,
        );

        await transaction.notification.create({
          data: {
            userId,
            appointmentId: createdAppointment.id,
            queueEntryId: queue.id,
            type: "APPOINTMENT_CONFIRMATION",
            channel: "IN_APP",
            status: "SENT",
            title: "Appointment request received",
            message: `Your appointment request for ${input.appointmentDate} at ${slot.startTime} has been received. Your queue number is ${queue.queueNumber}.`,
            sentAt: new Date(),
          },
        });

        return createdAppointment.id;
      },
      { isolationLevel: "Serializable" },
    );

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
        "The selected appointment slot is no longer available.",
        409,
      );
    }

    throw error;
  }
}

export async function cancelPatientAppointment(userId, appointmentId, reason) {
  const patient = await getPatientForUser(userId);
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
