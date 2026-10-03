import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
import { restorePatient } from "./patientArchiveService.js";
import {
  getBusinessDateText,
  getBusinessTimeText,
} from "../common/utils/date.js";
import {
  getDoctorAppointmentWindows,
  getDoctorAvailability,
  toDatabaseDate,
} from "./doctorService.js";
import { expirePastAppointments } from "./appointmentExpiryService.js";
import { getPatientForUser } from "./patientService.js";
import { assignQueueEntry, cancelActiveQueueEntry } from "./queueService.js";
import { triggerSmsDispatch } from "./smsService.js";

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

/* Which paths a doctor offers on one date, from that date's weekly windows.
 *
 * getDoctorAvailability already reports the date's methods, so this stays a
 * single source of truth rather than a second copy of the window rules. */
async function getDateMethods(doctorId, dateString) {
  const availability = await getDoctorAvailability(doctorId, dateString);
  return availability.methods ?? [];
}

/* Resolves the booking path when the patient did not name one. A date offering
 * exactly one method needs no choice; a date offering both does. */
function resolveBookingPath(requestedPath, methods) {
  if (requestedPath) {
    if (!methods.includes(requestedPath)) {
      throw new AppError(
        requestedPath === "SCHEDULE"
          ? "This doctor does not accept clinic-list bookings on this date."
          : "The doctor does not accept appointment requests on this date.",
        409,
      );
    }
    return requestedPath;
  }

  if (methods.length === 0) {
    throw new AppError(
      "This doctor is not accepting bookings on this date.",
      409,
    );
  }

  if (methods.length > 1) {
    throw new AppError(
      "Choose whether to join the clinic list or request an appointment time.",
      400,
    );
  }

  return methods[0];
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

  const bookingPath = resolveBookingPath(
    input.bookingPath,
    await getDateMethods(input.doctorId, input.appointmentDate),
  );
  const joinsClinicQueueImmediately = bookingPath === "SCHEDULE";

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
        ? await (async () => {
            /* A request must land inside a window the doctor opened for
             * appointments on that weekday. Without this check the path
             * ignored the weekly schedule entirely, so a request for 2am on a
             * Sunday reached the secretary to be rejected by hand. */
            const windows = await getDoctorAppointmentWindows(
              input.doctorId,
              input.appointmentDate,
            );

            if (windows.length === 0) {
              throw new AppError(
                "The doctor does not accept appointment requests on this date.",
                409,
              );
            }

            const window = windows.find(
              (item) =>
                input.startTime >= item.startTime &&
                input.startTime < item.endTime,
            );

            if (!window) {
              const offered = windows
                .map((item) => `${item.startTime} to ${item.endTime}`)
                .join(", ");
              throw new AppError(
                `Select a time inside the appointment hours for this date (${offered}).`,
                409,
              );
            }

            return {
              scheduleId: null,
              startTime: input.startTime,
              // The window owns the visit length; 30 minutes used to be
              // hardcoded regardless of how the doctor configured the day.
              endTime: minutesToTime(
                Math.min(
                  timeToMinutes(input.startTime) + window.slotDurationMinutes,
                  timeToMinutes(window.endTime),
                ),
              ),
            };
          })()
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

            /* A patient who books again must not stay invisible to the desk
               that is about to see them. No-op for the overwhelming majority
               of bookings, where nothing was archived, and idempotent because
               this transaction can be retried. */
            await restorePatient({ actorUserId: userId }, patient.id, {
              automatic: true,
              database: transaction,
              missingIsError: false,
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

    void triggerSmsDispatch();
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
  const cancelledAt = new Date();
  let updatedAppointment;
  try {
    updatedAppointment = await runSerializableTransaction(
      prisma,
      async (transaction) => {
        const appointment = await transaction.appointment.findFirst({
          where: { id: appointmentId, patientId: patient.id },
          include: { doctor: true, queue: true },
        });

        if (!appointment) {
          throw new AppError("Appointment not found.", 404);
        }

        if (
          !["PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE"].includes(
            appointment.status,
          )
        ) {
          throw new AppError(
            "Only pending, confirmed, checked-in, or waiting queue appointments can be cancelled.",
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

        const transition = await transaction.appointment.updateMany({
          where: {
            id: appointment.id,
            patientId: patient.id,
            status: appointment.status,
          },
          data: {
            status: "CANCELLED",
            cancellationReason: reason || null,
            cancelledById: userId,
            cancelledAt,
          },
        });
        if (transition.count !== 1) {
          throw new AppError(
            "This appointment changed while it was being cancelled. Refresh your appointments.",
            409,
          );
        }

        await cancelActiveQueueEntry(transaction, appointment.queue);

        await transaction.notification.create({
          data: {
            userId,
            appointmentId: appointment.id,
            queueEntryId: appointment.queue?.id ?? null,
            type: "APPOINTMENT_CANCELLED",
            channel: "IN_APP",
            status: "SENT",
            title: "Appointment cancelled",
            message: "Your appointment was cancelled successfully.",
            sentAt: cancelledAt,
          },
        });

        return transaction.appointment.findUniqueOrThrow({
          where: { id: appointment.id },
          include: { doctor: true, queue: true },
        });
      },
    );
  } catch (error) {
    if (error.code === "P2034") {
      throw new AppError(
        "This appointment changed while it was being cancelled. Refresh your appointments.",
        409,
      );
    }
    throw error;
  }
  void triggerSmsDispatch();
  return serializeAppointment(updatedAppointment);
}
