import crypto from "node:crypto";
import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { expirePastAppointments } from "./appointmentExpiryService.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { toDatabaseDate } from "./doctorService.js";
import { assignQueueEntry, cancelActiveQueueEntry } from "./queueService.js";
import { ensureConsultationCharge } from "./consultationBillingService.js";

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
    bookingMode: doctor.bookingMode,
  }));
}

export async function searchPatients(search) {
  const trimmedSearch = search?.trim() ?? "";
  const patients = await prisma.patient.findMany({
    where: {
      user: { role: { code: "PATIENT" } },
      OR: trimmedSearch
        ? [
            { firstName: { contains: trimmedSearch, mode: "insensitive" } },
            { lastName: { contains: trimmedSearch, mode: "insensitive" } },
            { contactNumber: { contains: trimmedSearch } },
            { user: { email: { contains: trimmedSearch, mode: "insensitive" } } },
          ]
        : undefined,
    },
    include: {
      user: true,
      appointments: {
        include: { doctor: true, queue: true },
        orderBy: [{ appointmentDate: "desc" }, { startTime: "desc" }],
        take: 1,
      },
      _count: { select: { appointments: true } },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: trimmedSearch ? 20 : 200,
  });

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

  return patients.map((patient) => ({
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
}

async function createWalkInPatient(transaction, input) {
  const patientRole = await transaction.role.findUnique({
    where: { code: "PATIENT" },
  });
  if (!patientRole) {
    throw new AppError("Patient role is not configured.", 500);
  }

  const localId = crypto.randomUUID();
  try {
    const user = await transaction.user.create({
      data: {
        email: `walkin.${localId}@local.eopd`,
        roleId: patientRole.id,
        termsAcceptedAt: new Date(),
        termsVersion: "staff-registration-1.0",
        patient: {
          create: {
            firstName: input.firstName,
            middleName: input.middleName || null,
            lastName: input.lastName,
            suffix: input.suffix || null,
            contactNumber: input.contactNumber,
            gender: input.gender || null,
            addressLine: input.addressLine,
            city: input.city || null,
            province: input.province || null,
            postalCode: input.postalCode || null,
            dateOfBirth: toDatabaseDate(input.dateOfBirth),
          },
        },
      },
    });
    return transaction.patient.findUniqueOrThrow({
      where: { userId: user.id },
    });
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError(
        "A patient with this contact number already exists. Search for the existing patient instead.",
        409,
      );
    }
    throw error;
  }
}

export async function registerWalkIn(userId, input) {
  await getStaffForUser(userId);
  if (input.appointmentDate !== getBusinessDateText()) {
    throw new AppError("Walk-in visits must use today's date.", 400);
  }

  const appointmentDate = toDatabaseDate(input.appointmentDate);

  const doctor = await prisma.doctor.findFirst({
    where: { id: input.doctorId, user: { status: "ACTIVE" } },
  });
  if (!doctor) {
    throw new AppError("Selected doctor is unavailable.", 404);
  }

  const result = await prisma.$transaction(async (transaction) => {
    const patient = input.existingPatientId
      ? await transaction.patient.findUnique({
          where: { id: input.existingPatientId },
        })
      : await createWalkInPatient(transaction, input.newPatient);
    if (!patient) {
      throw new AppError("Patient not found.", 404);
    }

    let appointment;
    try {
      appointment = await transaction.appointment.create({
        data: {
          patientId: patient.id,
          doctorId: doctor.id,
          appointmentDate,
          startTime: input.startTime,
          endTime: input.endTime,
          reasonForVisit: input.reasonForVisit || null,
          source: "WALK_IN",
          status: "CHECKED_IN",
          bookedById: userId,
          checkedInAt: new Date(),
        },
      });
    } catch (error) {
      if (error.code === "P2002") {
        throw new AppError(
          "This patient already has a visit with the doctor at that time.",
          409,
        );
      }
      throw error;
    }

    const queue = await assignQueueEntry(
      transaction,
      userId,
      appointment,
      input.priorityCategory || null,
    );
    return { appointmentId: appointment.id, queueNumber: queue.queueNumber };
  });

  await logStaffAction(
    userId,
    "WALK_IN_REGISTERED",
    "APPOINTMENT",
    result.appointmentId,
    result,
  );
  return result;
}

export async function listStaffAppointments(query) {
  await expirePastAppointments({ doctorId: query.doctorId });
  const appointments = await prisma.appointment.findMany({
    where: {
      appointmentDate: query.date ? toDatabaseDate(query.date) : undefined,
      doctorId: query.doctorId,
      status: query.status,
    },
    include: {
      patient: true,
      doctor: true,
      queue: true,
      priorityRequest: true,
    },
    orderBy:
      query.status === "COMPLETED"
        ? [
            { appointmentDate: "desc" },
            { completedAt: "desc" },
            { startTime: "desc" },
          ]
        : [{ appointmentDate: "desc" }, { startTime: "asc" }],
    take: 300,
  });
  return appointments.map(serializeAppointment);
}

export async function processStaffAppointment(
  userId,
  appointmentId,
  input,
) {
  await getStaffForUser(userId);
  await expirePastAppointments({ appointmentId });
  const appointment = await prisma.appointment.findUnique({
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
  if (
    input.status === "CHECKED_IN" &&
    dateText(appointment.appointmentDate) !== getBusinessDateText()
  ) {
    throw new AppError("Only today's appointments can be checked in.", 409);
  }

  const allowed = {
    PENDING: ["CONFIRMED", "REJECTED", "CANCELLED"],
    CONFIRMED: ["CHECKED_IN", "CANCELLED"],
    CHECKED_IN: ["CANCELLED"],
  };
  if (!(allowed[appointment.status] ?? []).includes(input.status)) {
    throw new AppError(
      `A ${appointment.status.toLowerCase().replaceAll("_", " ")} appointment cannot be changed to ${input.status.toLowerCase().replaceAll("_", " ")}.`,
      409,
    );
  }

  const data = { status: input.status };
  if (input.status === "CONFIRMED") {
    data.confirmedAt = new Date();
    data.reviewedById = userId;
    data.reviewedAt = data.confirmedAt;
    data.rejectionReason = null;
  }
  if (input.status === "REJECTED") {
    data.reviewedById = userId;
    data.reviewedAt = new Date();
    data.rejectionReason = input.cancellationReason;
  }
  if (input.status === "CHECKED_IN") {
    data.checkedInAt = new Date();
  }
  if (input.status === "CANCELLED") {
    data.cancelledAt = new Date();
    data.cancelledById = userId;
    data.cancellationReason = input.cancellationReason;
  }

  await prisma.$transaction(async (transaction) => {
    await transaction.appointment.update({
      where: { id: appointmentId },
      data,
    });
    if (input.status === "CANCELLED") {
      await cancelActiveQueueEntry(transaction, appointment.queue);
    }
    await transaction.notification.create({
      data: {
        userId: appointment.patient.userId,
        appointmentId,
        queueEntryId: appointment.queue?.id ?? null,
        type:
          input.status === "CANCELLED"
            ? "APPOINTMENT_CANCELLED"
            : "APPOINTMENT_UPDATED",
        channel: "IN_APP",
        status: "SENT",
        title:
          input.status === "REJECTED"
            ? "Appointment request rejected"
            : "Appointment updated",
        message:
          input.status === "REJECTED"
            ? `Your appointment request was rejected. Reason: ${input.cancellationReason}`
            : `Your appointment status is now ${input.status.toLowerCase().replaceAll("_", " ")}.`,
        sentAt: new Date(),
      },
    });
  });

  const updated = await prisma.appointment.findUniqueOrThrow({
    where: { id: appointmentId },
    include: {
      patient: true,
      doctor: true,
      queue: true,
      priorityRequest: true,
    },
  });
  await logStaffAction(
    userId,
    "APPOINTMENT_PROCESSED",
    "APPOINTMENT",
    appointmentId,
    { from: appointment.status, to: input.status },
  );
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
    entries: session.queues
      .map(serializeQueue)
      .sort((left, right) => {
        const leftPriority = left.priority?.status === "APPROVED" ? 0 : 1;
        const rightPriority = right.priority?.status === "APPROVED" ? 0 : 1;
        return leftPriority - rightPriority || left.queueNumber - right.queueNumber;
      }),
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

  const updated = await prisma.queueSession.update({
    where: { id: sessionId },
    data: {
      status,
      closedById: status === "CLOSED" ? userId : null,
      closedAt: status === "CLOSED" ? new Date() : null,
    },
  });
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
  });
  if (!existing) {
    throw new AppError("Priority request not found.", 404);
  }
  if (existing.status !== "PENDING") {
    throw new AppError("This priority request has already been reviewed.", 409);
  }

  const updated = await prisma.priorityRequest.update({
    where: { id: requestId },
    data: {
      status: input.status,
      verificationNote: input.verificationNote || null,
      verifiedById: userId,
      verifiedAt: new Date(),
    },
  });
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
