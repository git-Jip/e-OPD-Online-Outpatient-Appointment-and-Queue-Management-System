import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import {
  isSerializationConflict,
  runSerializableTransaction,
} from "../common/utils/transaction.js";
import { buildPatientSearchWhere } from "../common/utils/patientSearch.js";
import { orderQueueBoard } from "./queueOrderService.js";
import {
  listArchivedPatientIds,
  listArchivedPatients,
  restorePatient,
} from "./patientArchiveService.js";
import { expirePastAppointments } from "./appointmentExpiryService.js";
import { getBusinessDateText, getBusinessTimeText } from "../common/utils/date.js";
import { resolveClinicEndTime } from "./clinicEndTimeService.js";
import { toDatabaseDate } from "./doctorService.js";
import { cancelActiveQueueEntry, patientQueueStatusNotice } from "./queueService.js";
import { checkInAppointmentToQueue } from "./appointmentCheckInService.js";
import { registerWalkInVisit } from "./walkInService.js";
import { isInvitationEligibleUser } from "./patientInvitationService.js";
import { ensureConsultationCharge } from "./consultationBillingService.js";
import { triggerSmsDispatch } from "./smsService.js";
import { findPatientDirectoryPage } from "./patientDirectoryPage.js";

const activeQueueStatuses = ["WAITING", "CALLED", "SERVING"];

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

function serializeAppointment(appointment) {
  return {
    id: appointment.id,
    appointmentDate: dateText(appointment.appointmentDate),
    startTime: appointment.startTime,
    endTime: appointment.endTime,
    source: appointment.source,
    bookingPath: appointment.bookingPath,
    status: appointment.status,
    reasonForVisit: appointment.reasonForVisit,
    diagnosis: appointment.diagnosis,
    cancellationReason: appointment.cancellationReason,
    rejectionReason: appointment.rejectionReason,
    patient: {
      id: appointment.patient.id,
      name: fullName(appointment.patient),
      contactNumber: appointment.patient.contactNumber,
    },
    doctor: {
      id: appointment.doctor.id,
      name: fullName(appointment.doctor),
      specialization: appointment.doctor.specialization,
      roomNumber: appointment.doctor.roomNumber,
    },
    queue: appointment.queue
      ? {
          id: appointment.queue.id,
          queueNumber: appointment.queue.queueNumber,
          status: appointment.queue.status,
        }
      : null,
    priority: appointment.priorityRequest
      ? {
          id: appointment.priorityRequest.id,
          category: appointment.priorityRequest.category,
          status: appointment.priorityRequest.status,
        }
      : null,
  };
}

function serializeQueue(queue) {
  return {
    id: queue.id,
    queueNumber: queue.queueNumber,
    status: queue.status,
    checkedInAt: queue.checkedInAt.toISOString(),
    patient: {
      id: queue.patient.id,
      name: fullName(queue.patient),
      contactNumber: queue.patient.contactNumber,
    },
    appointment: queue.appointment
      ? {
          id: queue.appointment.id,
          startTime: queue.appointment.startTime,
          status: queue.appointment.status,
          source: queue.appointment.source,
        }
      : null,
    priority: queue.priorityRequest
      ? {
          id: queue.priorityRequest.id,
          category: queue.priorityRequest.category,
          status: queue.priorityRequest.status,
        }
      : null,
  };
}

function serializePriority(request) {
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

function serializeStaffProfile(staff) {
  return {
    role: "OPD_STAFF",
    id: staff.id,
    email: staff.user.email,
    firstName: staff.firstName,
    middleName: staff.middleName ?? "",
    lastName: staff.lastName,
    suffix: staff.suffix ?? "",
    contactNumber: staff.contactNumber,
    employeeNumber: staff.employeeNumber,
    position: staff.position,
    isActive: staff.isActive,
  };
}

async function logStaffAction(userId, action, entityType, entityId, newValues) {
  await prisma.auditTrail.create({
    data: {
      actorUserId: userId,
      action,
      entityType,
      entityId,
      newValues,
    },
  });
}

export async function getStaffForUser(userId) {
  const staff = await prisma.oPDStaff.findUnique({
    where: { userId },
  });
  if (!staff?.isActive) {
    throw new AppError("Active OPD staff profile not found.", 404);
  }
  return staff;
}

export async function getStaffProfileForUser(userId) {
  const staff = await prisma.oPDStaff.findUnique({
    where: { userId },
    include: { user: true },
  });

  if (!staff?.isActive) {
    throw new AppError("Active OPD staff profile not found.", 404);
  }

  return serializeStaffProfile(staff);
}

export async function updateStaffProfile(userId, input) {
  const staff = await prisma.oPDStaff.findUnique({
    where: { userId },
  });

  if (!staff?.isActive) {
    throw new AppError("Active OPD staff profile not found.", 404);
  }

  try {
    await prisma.$transaction(async (transaction) => {
      await transaction.user.update({
        where: { id: userId },
        data: { email: input.email },
      });
      await transaction.oPDStaff.update({
        where: { id: staff.id },
        data: {
          firstName: input.firstName,
          middleName: input.middleName || null,
          lastName: input.lastName,
          suffix: input.suffix || null,
          contactNumber: input.contactNumber,
          position: input.position,
        },
      });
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

  return getStaffProfileForUser(userId);
}

export async function listStaffDoctors() {
  const doctors = await prisma.doctor.findMany({
    where: { user: { status: "ACTIVE" } },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  return doctors.map((doctor) => ({
    id: doctor.id,
    name: fullName(doctor),
    specialization: doctor.specialization,
    roomNumber: doctor.roomNumber,
    isAcceptingAppointments: doctor.isAcceptingAppointments,
  }));
}

export async function searchPatients(search, view = "ACTIVE", paging = {}) {
  const trimmedSearch = search?.trim() ?? "";
  const archivedView = view === "ARCHIVED";
  const archivedIds = await listArchivedPatientIds();

  /* Nothing archived means the default list needs no condition at all, and
     the archived list is empty without a second query. */
  if (archivedView && archivedIds.length === 0) {
    if (paging.cursor) {
      throw new AppError("Patient page cursor is invalid. Start at the first page.", 400);
    }
    return paging.pageSize
      ? { patients: [], pageInfo: { nextCursor: null } }
      : [];
  }

  const archiveScope = archivedView
    ? { id: { in: archivedIds } }
    : archivedIds.length
      ? { id: { notIn: archivedIds } }
      : {};
  const archiveDetails = archivedView ? await listArchivedPatients() : null;
  const patientQuery = {
    where: {
      user: { role: { code: "PATIENT" } },
      ...archiveScope,
      ...buildPatientSearchWhere(trimmedSearch, { includeEmail: true }),
    },
    include: {
      user: { include: { role: true } },
      appointments: {
        include: { doctor: true, queue: true },
        orderBy: [{ appointmentDate: "desc" }, { startTime: "desc" }],
        take: 1,
      },
      _count: { select: { appointments: true } },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: trimmedSearch ? 20 : 200,
  };
  const page = paging.pageSize
    ? await findPatientDirectoryPage(prisma, {
        where: patientQuery.where,
        include: patientQuery.include,
        pageSize: paging.pageSize,
        cursor: paging.cursor,
      })
    : null;
  const patients = page?.patients ?? await prisma.patient.findMany(patientQuery);

  const completedAppointments = patients.length
    ? await prisma.appointment.findMany({
        where: {
          patientId: { in: patients.map((patient) => patient.id) },
          status: "COMPLETED",
        },
        include: { doctor: true, queue: true },
        orderBy: [{ appointmentDate: "desc" }, { startTime: "desc" }],
      })
    : [];
  const completedByPatient = new Map();

  for (const appointment of completedAppointments) {
    const patientVisits = completedByPatient.get(appointment.patientId) ?? [];
    patientVisits.push(appointment);
    completedByPatient.set(appointment.patientId, patientVisits);
  }

  const results = patients.map((patient) => ({
    ...(archiveDetails
      ? { archive: archiveDetails.get(patient.id) ?? null }
      : {}),
    id: patient.id,
    name: fullName(patient),
    contactNumber: patient.contactNumber,
    email: patient.user.firebaseUid ? patient.user.email : null,
    hasOnlineAccount: Boolean(patient.user.firebaseUid),
    isInvitationEligible: isInvitationEligibleUser(patient.user),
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
    visitHistory: (completedByPatient.get(patient.id) ?? []).map(
      (appointment) => ({
        id: appointment.id,
        appointmentDate: dateText(appointment.appointmentDate),
        startTime: appointment.startTime,
        endTime: appointment.endTime,
        bookingPath: appointment.bookingPath,
        reasonForVisit: appointment.reasonForVisit,
        diagnosis: appointment.diagnosis,
        status: appointment.status,
        doctor: {
          id: appointment.doctor.id,
          name: fullName(appointment.doctor),
          specialization: appointment.doctor.specialization,
        },
        queue: appointment.queue
          ? {
              queueNumber: appointment.queue.queueNumber,
              status: appointment.queue.status,
            }
          : null,
      }),
    ),
    latestAppointment: patient.appointments?.[0]
      ? {
          id: patient.appointments[0].id,
          appointmentDate: dateText(patient.appointments[0].appointmentDate),
          startTime: patient.appointments[0].startTime,
          reasonForVisit: patient.appointments[0].reasonForVisit,
          diagnosis: patient.appointments[0].diagnosis,
          status: patient.appointments[0].status,
          doctor: {
            id: patient.appointments[0].doctor.id,
            name: fullName(patient.appointments[0].doctor),
            specialization: patient.appointments[0].doctor.specialization,
          },
          queue: patient.appointments[0].queue
            ? {
                queueNumber: patient.appointments[0].queue.queueNumber,
                status: patient.appointments[0].queue.status,
              }
            : null,
        }
      : null,
  }));
  return page
    ? { patients: results, pageInfo: { nextCursor: page.nextCursor } }
    : results;
}

export async function registerWalkIn(userId, input, clientOrigin) {
  await getStaffForUser(userId);
  // OPD staff work across doctors, so the doctor comes from the request.
  return registerWalkInVisit({
    actorUserId: userId,
    doctorId: input.doctorId,
    auditAction: "WALK_IN_REGISTERED",
    input,
    clientOrigin,
  });
}

export async function listStaffAppointments(query) {
  await expirePastAppointments({ doctorId: query.doctorId });
  const where = {
    appointmentDate: query.date ? toDatabaseDate(query.date) : undefined,
    doctorId: query.doctorId,
    doctor: query.specialization
      ? { specialization: query.specialization }
      : undefined,
    source: query.source,
    patient: query.patient ? buildPatientSearchWhere(query.patient) : undefined,
    status: query.status,
  };
  const include = {
    patient: true,
    doctor: true,
    queue: true,
    priorityRequest: true,
  };
  const appointments = await prisma.appointment.findMany({
    where,
    include,
    orderBy:
      query.status === "COMPLETED"
        ? [
            { appointmentDate: "desc" },
            { completedAt: "desc" },
            { startTime: "desc" },
            { id: "desc" },
          ]
        : [{ appointmentDate: "desc" }, { startTime: "asc" }, { id: "asc" }],
    cursor: query.cursor ? { id: query.cursor } : undefined,
    skip: query.cursor ? 1 : 0,
    take: query.limit + 1,
  });
  const page = appointments.slice(0, query.limit);
  let summary;
  if (query.summary === "true") {
    const [statusCounts, worklist] = await Promise.all([
      prisma.appointment.groupBy({
        by: ["status"],
        where,
        _count: { _all: true },
      }),
      prisma.appointment.findMany({
        where: {
          ...where,
          status: { in: ["PENDING", "CONFIRMED", "CHECKED_IN"] },
        },
        include,
        orderBy: [
          { appointmentDate: "asc" },
          { startTime: "asc" },
          { id: "asc" },
        ],
        take: 8,
      }),
    ]);
    const counts = Object.fromEntries(
      statusCounts.map((row) => [row.status, row._count._all]),
    );
    summary = {
      total: statusCounts.reduce((total, row) => total + row._count._all, 0),
      counts,
      worklist: worklist.map(serializeAppointment),
    };
  }
  return {
    appointments: page.map(serializeAppointment),
    nextCursor: appointments.length > query.limit ? page.at(-1)?.id ?? null : null,
    ...(summary ? { summary } : {}),
  };
}

export async function processStaffAppointment(
  userId,
  appointmentId,
  input,
) {
  await getStaffForUser(userId);
  await expirePastAppointments({ appointmentId });
  const allowed = {
    PENDING: ["CANCELLED"],
    CONFIRMED: ["CHECKED_IN", "CANCELLED"],
    CHECKED_IN: ["CANCELLED"],
  };
  const changedAt = new Date();
  let updated;
  try {
    updated = await runSerializableTransaction(
      prisma,
      async (transaction) => {
        const appointment = await transaction.appointment.findUnique({
          where: { id: appointmentId },
          include: {
            patient: true,
            doctor: true,
            queue: true,
            priorityRequest: true,
          },
        });
        if (!appointment) {
          throw new AppError("Appointment not found.", 404);
        }

        // A repeated check-in returns the number already issued and does not
        // create a second queue entry, notice, or audit record.
        if (
          input.status === "CHECKED_IN" &&
          appointment.status === "IN_QUEUE" &&
          appointment.queue
        ) {
          return appointment;
        }

        if (!(allowed[appointment.status] ?? []).includes(input.status)) {
          throw new AppError(
            `A ${appointment.status.toLowerCase().replaceAll("_", " ")} appointment cannot be changed to ${input.status.toLowerCase().replaceAll("_", " ")}.`,
            409,
          );
        }

        let queue = null;
        if (input.status === "CHECKED_IN") {
          queue = await checkInAppointmentToQueue(
            transaction,
            userId,
            appointment,
            changedAt,
          );
        } else {
          const transition = await transaction.appointment.updateMany({
            where: {
              id: appointmentId,
              status: appointment.status,
            },
            data: {
              status: "CANCELLED",
              cancelledAt: changedAt,
              cancelledById: userId,
              cancellationReason: input.cancellationReason,
            },
          });
          if (transition.count !== 1) {
            throw new AppError(
              "This appointment changed while it was being updated. Refresh the appointment list.",
              409,
            );
          }
          await cancelActiveQueueEntry(transaction, appointment.queue);
        }

        // Queue assignment already creates the patient's single check-in notice.
        if (!queue) {
          await transaction.notification.create({
            data: {
              userId: appointment.patient.userId,
              appointmentId,
              queueEntryId: appointment.queue?.id ?? null,
              type: "APPOINTMENT_CANCELLED",
              channel: "IN_APP",
              status: "SENT",
              title: "Appointment updated",
              message: "Your appointment status is now cancelled.",
              sentAt: changedAt,
            },
          });
        }

        const savedAppointment =
          await transaction.appointment.findUniqueOrThrow({
            where: { id: appointmentId },
            include: {
              patient: true,
              doctor: true,
              queue: true,
              priorityRequest: true,
            },
          });

        await transaction.auditTrail.create({
          data: {
            actorUserId: userId,
            action:
              input.status === "CHECKED_IN"
                ? "APPOINTMENT_CHECKED_IN"
                : "APPOINTMENT_PROCESSED",
            entityType: "APPOINTMENT",
            entityId: appointmentId,
            newValues: {
              from: appointment.status,
              to: savedAppointment.status,
              ...(savedAppointment.queue
                ? { queueNumber: savedAppointment.queue.queueNumber }
                : {}),
            },
          },
        });

        return savedAppointment;
      },
      {
        retryCodes:
          input.status === "CHECKED_IN" ? ["P2034", "P2002"] : ["P2034"],
      },
    );
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError("This appointment is already checked in.", 409);
    }
    if (isSerializationConflict(error)) {
      throw new AppError(
        "This appointment changed while it was being updated. Refresh the appointment list.",
        409,
      );
    }
    throw error;
  }
  void triggerSmsDispatch();
  return serializeAppointment(updated);
}

export async function listQueueSessions(query) {
  const queueDate = query.date
    ? toDatabaseDate(query.date)
    : toDatabaseDate(getBusinessDateText());
  const sessions = await prisma.queueSession.findMany({
    where: {
      queueDate,
      doctorId: query.doctorId,
    },
    include: {
      doctor: true,
      queues: {
        include: {
          patient: true,
          appointment: true,
          priorityRequest: true,
        },
        orderBy: { queueNumber: "asc" },
      },
    },
    orderBy: { doctor: { lastName: "asc" } },
  });

  return sessions.map((session) => ({
    id: session.id,
    queueDate: dateText(session.queueDate),
    status: session.status,
    currentlyServingNumber: session.currentlyServingNumber,
    doctor: {
      id: session.doctor.id,
      name: fullName(session.doctor),
      specialization: session.doctor.specialization,
      roomNumber: session.doctor.roomNumber,
    },
    // Ordered before serialization so staff see the same lanes, interleaving
    // and positions as the secretary board. The previous local sort ignored
    // queue status entirely, so a completed entry could outrank a waiting one.
    entries: orderQueueBoard(session.queues).map((queue) => ({
      ...serializeQueue(queue),
      lane: queue.lane,
      boardPosition: queue.boardPosition,
    })),
  }));
}

export async function updateQueueEntryStatus(userId, queueId, status) {
  await getStaffForUser(userId);
  const queue = await prisma.queue.findUnique({
    where: { id: queueId },
    include: {
      patient: true,
      appointment: true,
      priorityRequest: true,
      queueSession: { include: { doctor: true } },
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
    appointmentData.cancellationReason = "Cancelled by OPD staff from queue.";
  }

  try {
    await prisma.$transaction(
      async (transaction) => {
        if (["CALLED", "SERVING"].includes(status)) {
          const now = new Date();
          const today = getBusinessDateText(now);
          const clinicDate = dateText(queue.queueSession.queueDate);
          const clinicEndTime = clinicDate === today
            ? await resolveClinicEndTime({
                doctorId: queue.queueSession.doctorId,
                clinicDate,
              }, transaction)
            : null;
          if (
            clinicDate < today ||
            (clinicEndTime && getBusinessTimeText(now) >= clinicEndTime)
          ) {
            throw new AppError("Clinic hours have ended. Refresh the queue.", 409);
          }
        }

        const queueUpdate = await transaction.queue.updateMany({
          where: {
            id: queueId,
            status: queue.status,
            appointmentId: queue.appointmentId,
            queueSession: {
              is: { status: status === "CALLED" ? "OPEN" : { not: "CLOSED" } },
            },
          },
          data: queueData,
        });
        if (!queueUpdate.count) {
          throw new AppError("The queue changed. Refresh the queue and try again.", 409);
        }

        if (["CALLED", "SERVING"].includes(status)) {
          await restorePatient({ actorUserId: userId }, queue.patientId, {
            automatic: true,
            database: transaction,
            missingIsError: false,
          });
        }
        if (status === "CALLED") {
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
              "Finish the current patient before calling another patient.",
              409,
            );
          }
        }

        if (queue.appointment && Object.keys(appointmentData).length > 0) {
          const appointmentUpdate = await transaction.appointment.updateMany({
            where: { id: queue.appointment.id, status: queue.appointment.status },
            data: appointmentData,
          });
          if (!appointmentUpdate.count) {
            throw new AppError("The visit changed. Refresh the queue and try again.", 409);
          }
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
            ...patientQueueStatusNotice(queue, status, queue.queueSession.doctor.roomNumber),
            sentAt: new Date(),
          },
        });

      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    if (isSerializationConflict(error)) {
      throw new AppError(
        "The queue changed while it was being updated. Refresh the queue.",
        409,
      );
    }
    throw error;
  }
  void triggerSmsDispatch();

  const updated = await prisma.queue.findUniqueOrThrow({
    where: { id: queueId },
    include: {
      patient: true,
      appointment: true,
      priorityRequest: true,
    },
  });
  await logStaffAction(userId, "QUEUE_STATUS_CHANGED", "QUEUE", queueId, {
    from: queue.status,
    to: status,
  });
  return serializeQueue(updated);
}

export async function updateQueueSessionStatus(userId, sessionId, status) {
  await getStaffForUser(userId);
  const session = await prisma.queueSession.findUnique({
    where: { id: sessionId },
  });
  if (!session) {
    throw new AppError("Queue session not found.", 404);
  }
  if (session.status === "CLOSED") {
    throw new AppError("A closed queue session cannot be reopened.", 409);
  }
  if (status === "CLOSED") {
    const activeEntries = await prisma.queue.count({
      where: {
        queueSessionId: sessionId,
        status: { in: activeQueueStatuses },
      },
    });
    if (activeEntries > 0) {
      throw new AppError(
        "Complete, skip, or cancel all active queue entries before closing.",
        409,
      );
    }
  }

  const updated = await prisma.$transaction(async (transaction) => {
    const saved = await transaction.queueSession.update({
      where: { id: sessionId },
      data: {
        status,
        closedById: status === "CLOSED" ? userId : null,
        closedAt: status === "CLOSED" ? new Date() : null,
      },
    });
    return saved;
  });
  void triggerSmsDispatch();
  await logStaffAction(
    userId,
    "QUEUE_SESSION_STATUS_CHANGED",
    "QUEUE_SESSION",
    sessionId,
    { from: session.status, to: status },
  );
  return { id: updated.id, status: updated.status };
}

export async function createPriorityRequest(userId, input) {
  await getStaffForUser(userId);
  const queue = await prisma.queue.findUnique({
    where: { id: input.queueEntryId },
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
  await logStaffAction(
    userId,
    "PRIORITY_REQUEST_CREATED",
    "PRIORITY_REQUEST",
    request.id,
    { category: request.category, status: request.status },
  );
  return request;
}

export async function listPriorityRequests(query) {
  const requests = await prisma.priorityRequest.findMany({
    where: {
      status: query.status,
      queue: query.date
        ? { queueSession: { queueDate: toDatabaseDate(query.date) } }
        : undefined,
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
  return requests.map(serializePriority);
}

export async function verifyPriorityRequest(
  userId,
  requestId,
  input,
) {
  await getStaffForUser(userId);
  const existing = await prisma.priorityRequest.findUnique({
    where: { id: requestId },
    include: { queue: { include: { queueSession: true } } },
  });
  if (!existing) {
    throw new AppError("Priority request not found.", 404);
  }
  if (existing.status !== "PENDING") {
    throw new AppError("This priority request has already been reviewed.", 409);
  }

  const updated = await prisma.$transaction(async (transaction) => {
    const request = await transaction.priorityRequest.update({
      where: { id: requestId },
      data: {
        status: input.status,
        verificationNote: input.verificationNote || null,
        verifiedById: userId,
        verifiedAt: new Date(),
      },
    });
    return request;
  });
  void triggerSmsDispatch();
  await logStaffAction(
    userId,
    "PRIORITY_REQUEST_VERIFIED",
    "PRIORITY_REQUEST",
    requestId,
    {
      category: existing.category,
      status: input.status,
      note: input.verificationNote || null,
    },
  );
  return {
    id: updated.id,
    status: updated.status,
    verificationNote: updated.verificationNote,
  };
}
