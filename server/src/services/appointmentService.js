import { prisma } from "../config/prisma.js";
import { resolveBookingConcern } from "./doctorConcernService.js";
import { writeAuditTrail } from "./auditService.js";
import { AppError } from "../common/utils/AppError.js";
import {
  isSerializationConflict,
  runSerializableTransaction,
} from "../common/utils/transaction.js";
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
import { accessiblePatientIds } from "./patientRecordAccessService.js";
import { assertPatientDailyVisitAvailable } from "./patientDailyVisitService.js";
import { assertPatientBookingAllowed, getPatientBookingRestriction } from "./patientAttendanceService.js";
import { assignQueueEntry, cancelActiveQueueEntry } from "./queueService.js";
import { triggerSmsDispatch } from "./smsService.js";
import { notifyPriorityRequestSubmitted } from "./staffNotificationService.js";
import { priorityDocumentMetadata, removePriorityDocument, storePriorityDocument, validatePriorityDocument } from "./priorityDocumentStorageService.js";
import {
  fullAppointmentSlot,
  terminalAppointmentStatuses,
} from "./appointmentIntervals.js";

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
          ? "This doctor does not accept clinic-list registrations on this date."
          : "The doctor does not accept appointment requests on this date.",
        409,
      );
    }
    return requestedPath;
  }

  if (methods.length === 0) {
    throw new AppError(
      "This doctor is not accepting registrations on this date.",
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
    priority: appointment.priorityRequest ? {
      id: appointment.priorityRequest.id,
      category: appointment.priorityRequest.category,
      status: appointment.priorityRequest.status,
      document: priorityDocumentMetadata(appointment.priorityRequest),
    } : null,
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
  const patientIds = await accessiblePatientIds(userId);
  for (const patientId of patientIds) await expirePastAppointments({ patientId });
  const appointments = await prisma.appointment.findMany({
    where: { patientId: { in: patientIds } },
    include: { doctor: true, queue: true, priorityRequest: true },
    orderBy: [
      { createdAt: "desc" },
      { id: "desc" },
    ],
  });

  return {
    appointments: appointments.map(serializeAppointment),
    bookingRestriction: await getPatientBookingRestriction(prisma, patient.id),
  };
}

export async function bookPatientAppointment(userId, input, file) {
  if (file && !input.priorityCategory) throw new AppError("Choose a priority category before uploading an ID.", 400);
  validatePriorityDocument(file);
  const patient = await getPatientForUser(userId);
  await expirePastAppointments({ patientId: patient.id });
  await assertPatientBookingAllowed(prisma, patient.id);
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
      "Registration opens on the clinic day only.",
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
                  ? `Registration opens at ${availability.bookingOpensAt}.`
                  : "Today's clinic list is already full or unavailable.",
                409,
              );
            }

            return availableSlot;
          },
        )
      : input.startTime
        ? { scheduleId: null, startTime: input.startTime }
        : (() => {
            throw new AppError("Select a preferred appointment time.", 400);
          })();

  if (
    bookingPath === "APPOINTMENT" &&
    input.appointmentDate === getBusinessDateText() &&
    input.startTime <= getBusinessTimeText()
  ) {
    throw new AppError("Select a future appointment time.", 400);
  }

  let storedDocument;
  let bookingCommitted = false;
  try {
    if (file) storedDocument = await storePriorityDocument(file);
    let appointmentId;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        appointmentId = await prisma.$transaction(
          async (transaction) => {
            if (input.appointmentDate < getBusinessDateText()) {
              throw new AppError("Appointments cannot be booked in the past.", 400);
            }
            if (
              bookingPath === "SCHEDULE" &&
              input.appointmentDate !== getBusinessDateText()
            ) {
              throw new AppError("Registration opens on the clinic day only.", 409);
            }

            // Use the shared patient lock for both booking methods. Serializable
            // retries keep concurrent requests from reserving the same date.
            await restorePatient({ actorUserId: userId }, patient.id, {
              automatic: true,
              database: transaction,
              missingIsError: false,
            });

            await assertPatientBookingAllowed(transaction, patient.id);

            await assertPatientDailyVisitAvailable(transaction, {
              patientId: patient.id,
              userId,
              appointmentDate,
              bookingPath,
            });

            let bookingSlot = slot;
            if (bookingPath === "APPOINTMENT") {
              if (
                input.appointmentDate === getBusinessDateText() &&
                input.startTime <= getBusinessTimeText()
              ) {
                throw new AppError("Select a future appointment time.", 400);
              }
              const windows = await getDoctorAppointmentWindows(
                input.doctorId,
                input.appointmentDate,
                transaction,
              );
              const fullSlot = windows
                .map((window) => fullAppointmentSlot(window, input.startTime))
                .find(Boolean);
              if (!fullSlot) {
                if (
                  windows.length > 0 &&
                  !windows.some(
                    (window) =>
                      input.startTime >= window.startTime &&
                      input.startTime < window.endTime,
                  )
                ) {
                  const offered = windows
                    .map((window) => `${window.startTime} to ${window.endTime}`)
                    .join(", ");
                  throw new AppError(
                    `Select a time inside the appointment hours for this date (${offered}).`,
                    409,
                  );
                }
                throw new AppError(
                  "Select a complete appointment time aligned with the doctor's schedule.",
                  409,
                );
              }
              bookingSlot = { scheduleId: null, ...fullSlot };
            }
            const schedule = bookingSlot.scheduleId
              ? await transaction.doctorSchedule.findFirst({
                  where: {
                    id: bookingSlot.scheduleId,
                    doctorId: input.doctorId,
                    isActive: true,
                  },
                  select: { maxPatients: true },
                })
              : null;
            if (bookingSlot.scheduleId && !schedule) {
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
                      startTime: { lt: bookingSlot.endTime },
                      endTime: { gt: bookingSlot.startTime },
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
                ...(bookingPath === "APPOINTMENT"
                  ? {
                      NOT: { AND: [{ source: "WALK_IN" }, { bookingPath: "SCHEDULE" }] },
                      startTime: { lt: bookingSlot.endTime },
                      endTime: { gt: bookingSlot.startTime },
                    }
                  : { startTime: bookingSlot.startTime }),
                status: {
                  notIn: terminalAppointmentStatuses,
                },
              },
            });
            if (bookedCount >= (bookingPath === "APPOINTMENT" ? 1 : (schedule?.maxPatients ?? 1))) {
              throw new AppError(
                "The selected appointment slot is no longer available.",
                409,
              );
            }

            const createdAppointment = await transaction.appointment.create({
              data: {
                patientId: patient.id,
                doctorId: input.doctorId,
                scheduleId: bookingSlot.scheduleId,
                appointmentDate,
                startTime: bookingSlot.startTime,
                endTime: bookingSlot.endTime,
                reasonForVisit: await resolveBookingConcern(transaction, input, input.doctorId),
                source: "ONLINE",
                bookingPath,
                status: "CONFIRMED",
                bookedById: userId,
                confirmedAt: new Date(),
              },
            });
            await writeAuditTrail({ database: transaction, actorUserId: userId, action: "APPOINTMENT_BOOKED", entityType: "APPOINTMENT", entityId: createdAppointment.id,
              newValues: { patientId: patient.id, doctorId: input.doctorId, appointmentDate, startTime: bookingSlot.startTime, endTime: bookingSlot.endTime, bookingPath, status: createdAppointment.status } });

            if (input.priorityCategory) {
              const claim = await transaction.priorityRequest.create({
                data: {
                  patientId: patient.id,
                  appointmentId: createdAppointment.id,
                  category: input.priorityCategory,
                  ...storedDocument,
                },
              });
              await notifyPriorityRequestSubmitted(transaction, claim.id);
            }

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
              const requestedAt = new Date();

              await transaction.notification.create({
                data: {
                  userId,
                  appointmentId: createdAppointment.id,
                  type: "APPOINTMENT_CONFIRMATION",
                  channel: "IN_APP",
                  status: "SENT",
                  title: "Appointment booked",
                  message: `Your appointment for ${input.appointmentDate} at ${bookingSlot.startTime} is booked. Please let the OPD staff know when you're at the clinic.`,
                  sentAt: requestedAt,
                },
              });

              // Notify the doctor and assigned secretaries in the booking transaction.
              const secretaries = await transaction.doctorSecretary.findMany({
                where: {
                  assignedDoctorId: input.doctorId,
                  isActive: true,
                  user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR_SECRETARY", isActive: true } },
                },
                select: { userId: true },
              });

              const recipientIds = [...new Set([doctor.userId, ...secretaries.map((secretary) => secretary.userId)])];
              const patientName = [patient.firstName, patient.lastName]
                .filter(Boolean)
                .join(" ");

              await transaction.notification.createMany({
                data: recipientIds.map((recipientId) => ({
                  userId: recipientId,
                  appointmentId: createdAppointment.id,
                  type: "GENERAL",
                  channel: "IN_APP",
                  status: "SENT",
                  title: "New appointment",
                  message: `${patientName} booked an appointment for ${input.appointmentDate} at ${bookingSlot.startTime}. View it on the Appointments page.`,
                  sentAt: requestedAt,
                })),
              });
            }

            return createdAppointment.id;
          },
          { isolationLevel: "Serializable" },
        );
        bookingCommitted = true;
        break;
      } catch (transactionError) {
        if (isSerializationConflict(transactionError) && attempt < 2) {
          continue;
        }
        throw transactionError;
      }
    }

    void triggerSmsDispatch();
    const appointment = await prisma.appointment.findUniqueOrThrow({
      where: { id: appointmentId },
      include: { doctor: true, queue: true, priorityRequest: true },
    });
    return serializeAppointment(appointment);
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "You already have an appointment with this doctor at that time.",
        409,
      );
    }
    if (isSerializationConflict(error)) {
      throw new AppError(
        "The appointment list changed while registering. Please try again.",
        409,
      );
    }

    throw error;
  } finally {
    if (storedDocument && !bookingCommitted) await removePriorityDocument(storedDocument.documentStoragePath);
  }
}

export async function cancelPatientAppointment(userId, appointmentId, reason) {
  const patient = await getPatientForUser(userId);
  const patientIds = await accessiblePatientIds(userId);
  for (const patientId of patientIds) await expirePastAppointments({ patientId, appointmentId });
  const cancelledAt = new Date();
  let updatedAppointment;
  try {
    updatedAppointment = await runSerializableTransaction(
      prisma,
      async (transaction) => {
        const appointment = await transaction.appointment.findFirst({
          where: { id: appointmentId, patientId: { in: patientIds } },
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
            patientId: appointment.patientId,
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
        await writeAuditTrail({ database: transaction, actorUserId: userId, action: "APPOINTMENT_CANCELLED", entityType: "APPOINTMENT", entityId: appointment.id,
          oldValues: { status: appointment.status }, newValues: { status: "CANCELLED" }, reason });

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

        const secretaries = await transaction.doctorSecretary.findMany({
          where: {
            assignedDoctorId: appointment.doctorId,
            isActive: true,
            user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR_SECRETARY", isActive: true } },
          },
          select: { userId: true },
        });
        if (secretaries.length) {
          await transaction.notification.createMany({
            data: secretaries.map((secretary) => ({
              userId: secretary.userId,
              appointmentId: appointment.id,
              type: "GENERAL",
              channel: "IN_APP",
              status: "SENT",
              title: "Patient cancelled an appointment",
              message: `${patient.firstName} ${patient.lastName} cancelled their appointment for ${appointment.appointmentDate.toISOString().slice(0, 10)} at ${appointment.startTime}.${reason ? ` Reason: ${reason}` : ""}`,
              sentAt: cancelledAt,
              // Shared with the notification recovery worker to avoid duplicates.
              deduplicationKey: `staff:patient-cancelled:${appointment.id}:${secretary.userId}`,
            })),
            skipDuplicates: true,
          });
        }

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
