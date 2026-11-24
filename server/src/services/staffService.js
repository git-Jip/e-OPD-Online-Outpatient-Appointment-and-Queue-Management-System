import { patientAccountUserId } from "./patientRecordAccessService.js";
import { formatDoctorName } from "../../../shared/doctorName.js";
import { notifyPriorityRequestSubmitted } from "./staffNotificationService.js";
import { prisma } from "../config/prisma.js";
import { auditRecordChange } from "./auditService.js";
import { syncCompletedPatientHistory } from "./patientHospitalHistoryService.js";
import { AppError } from "../common/utils/AppError.js";
import {
  isSerializationConflict,
  runSerializableTransaction,
} from "../common/utils/transaction.js";
import { buildPatientSearchWhere } from "../common/utils/patientSearch.js";
import { orderQueueBoard, priorityRotationForCall, saveApprovedPriorityPlacement } from "./queueOrderService.js";
import {
  listArchivedPatientIds,
  listArchivedPatients,
  restorePatient,
} from "./patientArchiveService.js";
import { expirePastAppointments } from "./appointmentExpiryService.js";
import { getBusinessDateText, getBusinessTimeText } from "../common/utils/date.js";
import { resolveClinicEndTime } from "./clinicEndTimeService.js";
import { getDoctorAvailability, getDoctorScheduleWindows, toDatabaseDate } from "./doctorService.js";
import { patientQueueStatusNotice } from "./queueService.js";
import { registerWalkInVisit } from "./walkInService.js";
import { isInvitationEligibleUser } from "./patientInvitationService.js";
import { getPatientInvitationStates } from "./patientInvitationResendService.js";
import { ensureConsultationCharge } from "./consultationBillingService.js";
import { triggerSmsDispatch } from "./smsService.js";
import { findPatientDirectoryPage } from "./patientDirectoryPage.js";
import {
  canonicalPatientDirectoryWhere,
  matchingPatientRecordWhere,
  loadPatientDirectoryRecords,
} from "./patientDirectoryRecordsService.js";

const activeQueueStatuses = ["WAITING", "CALLED", "SERVING"];
const appointmentViewStatuses = {
  ACTIVE: ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"],
  HISTORY: ["COMPLETED", "CANCELLED", "NO_SHOW", "REJECTED", "EXPIRED"],
};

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
      name: formatDoctorName(appointment.doctor),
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
            name: formatDoctorName(request.queue.queueSession.doctor),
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
    include: { user: { select: { email: true } } },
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
      const updatedStaff = await transaction.oPDStaff.update({
        where: { id: staff.id },
        data: {
          firstName: input.firstName,
          middleName: input.middleName || null,
          lastName: input.lastName,
          suffix: input.suffix || null,
          contactNumber: input.contactNumber,
        },
      });
      await auditRecordChange({ database: transaction, actorUserId: userId, action: "STAFF_PROFILE_UPDATED", entityType: "OPD_STAFF", entityId: staff.id,
        before: { ...staff, email: staff.user?.email }, after: { ...updatedStaff, email: input.email },
        fields: ["firstName", "middleName", "lastName", "suffix", "email", "contactNumber"] });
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

export async function listStaffDoctors(query = {}) {
  const today = getBusinessDateText();
  const appointmentSelection = query.bookingPath === "APPOINTMENT";
  const doctors = await prisma.doctor.findMany({
    where: { user: { status: "ACTIVE" } },
    ...(appointmentSelection ? { include: {
      schedules: {
        where: {
          isActive: true,
          bookingMethod: { in: ["APPOINTMENT", "BOTH"] },
          OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: toDatabaseDate(today) } }],
        },
        select: { id: true },
      },
      scheduleExceptions: {
        where: {
          type: "AVAILABLE_OVERRIDE", exceptionDate: { gte: toDatabaseDate(today) },
          startTime: { not: null }, endTime: { not: null },
        },
        select: { id: true },
      },
    } } : {}),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const summaries = doctors.map((doctor) => ({
    id: doctor.id,
    name: formatDoctorName(doctor),
    specialization: doctor.specialization,
    roomNumber: doctor.roomNumber,
    isAcceptingAppointments: doctor.isAcceptingAppointments,
    ...(appointmentSelection ? {
      acceptsAppointments: doctor.isAcceptingAppointments &&
        (doctor.schedules.length > 0 || doctor.scheduleExceptions.length > 0),
    } : {}),
  }));
  if (!query.date || !query.bookingPath || summaries.length === 0) return summaries;

  const now = new Date();
  const currentTime = getBusinessTimeText(now);
  const unavailable = (reason, windows = []) => ({
    available: false, reason, windows, appointmentTimes: [],
  });
  const invalidDateReason = query.bookingPath === "SCHEDULE" && query.date !== today
    ? "By-schedule registration is available today only."
    : query.date < today ? "Appointments cannot be booked in the past." : null;
  if (invalidDateReason) {
    return summaries.map((doctor) => ({ ...doctor, walkInAvailability: unavailable(invalidDateReason) }));
  }

  const sessions = query.bookingPath === "SCHEDULE"
    ? await prisma.queueSession.findMany({
      where: { doctorId: { in: summaries.map((doctor) => doctor.id) }, queueDate: toDatabaseDate(query.date) },
      select: { doctorId: true, status: true },
    })
    : [];
  const queueStatuses = new Map(sessions.map((session) => [session.doctorId, session.status]));
  return Promise.all(summaries.map(async (doctor) => {
    let walkInAvailability;
    if (query.bookingPath === "SCHEDULE") {
      const dayWindows = await getDoctorScheduleWindows(doctor.id, query.date);
      const windows = dayWindows.filter((window) => window.endTime > currentTime);
      const queueStatus = queueStatuses.get(doctor.id);
      walkInAvailability = !dayWindows.length
        ? unavailable("No clinic on this date.")
        : !windows.length ? unavailable("Clinic hours have ended.")
          : queueStatus === "PAUSED" || queueStatus === "CLOSED"
            ? unavailable(`The clinic queue is ${queueStatus.toLowerCase()}.`, windows)
            : { available: true, reason: null, windows, appointmentTimes: [] };
    } else if (!doctor.isAcceptingAppointments) {
      walkInAvailability = unavailable("The doctor is not accepting appointments.");
    } else if (!doctor.acceptsAppointments) {
      walkInAvailability = unavailable("This doctor does not offer by-appointment visits.");
    } else {
      try {
        const availability = await getDoctorAvailability(doctor.id, query.date);
        const windows = availability.appointmentWindows.map(({ startTime, endTime }) => ({ startTime, endTime }));
        walkInAvailability = availability.appointmentTimes.length
          ? { available: true, reason: null, windows, appointmentTimes: availability.appointmentTimes }
          : unavailable(windows.length
            ? "No appointment times remain on this date. Choose another date."
            : "No appointment hours are set on this date. Choose another date.", windows);
      } catch (error) {
        if (!(error instanceof AppError) || error.statusCode !== 404) throw error;
        walkInAvailability = unavailable("The doctor is unavailable for appointments.");
      }
    }
    return { ...doctor, walkInAvailability };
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
    if (paging.summary === "true") return { totalPatients: 0 };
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
    where: canonicalPatientDirectoryWhere(
      { user: { role: { code: "PATIENT" } } },
      archiveScope,
      matchingPatientRecordWhere(buildPatientSearchWhere(trimmedSearch, { includeEmail: true })),
      paging.doctorId
        ? matchingPatientRecordWhere({ appointments: { some: { doctorId: paging.doctorId } } })
        : {},
    ),
    include: {
      user: { include: { role: true } },
      appointments: {
        include: { doctor: true, queue: true },
        orderBy: [{ appointmentDate: "desc" }, { startTime: "desc" }],
        take: 1,
      },
      _count: { select: { appointments: true } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: trimmedSearch ? 20 : 200,
  };
  if (paging.summary === "true") {
    return { totalPatients: await prisma.patient.count({ where: patientQuery.where }) };
  }
  const page = paging.pageSize
    ? await findPatientDirectoryPage(prisma, {
        where: patientQuery.where,
        include: patientQuery.include,
        pageSize: paging.pageSize,
        cursor: paging.cursor,
      })
    : null;
  const { patients, canonicalByRecordId, recordIds } = await loadPatientDirectoryRecords(
    page?.patients ?? await prisma.patient.findMany(patientQuery),
    { appointmentInclude: { doctor: true, queue: true } },
  );

  const completedAppointments = patients.length
    ? await prisma.appointment.findMany({
        where: {
          patientId: { in: recordIds },
          status: "COMPLETED",
        },
        include: { doctor: true, queue: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      })
    : [];
  const completedByPatient = new Map();

  for (const appointment of completedAppointments) {
    const patientId = canonicalByRecordId.get(appointment.patientId);
    const patientVisits = completedByPatient.get(patientId) ?? [];
    patientVisits.push(appointment);
    completedByPatient.set(patientId, patientVisits);
  }

  const invitationStates = await getPatientInvitationStates(patients);
  const results = patients.map((patient) => ({
    ...(archiveDetails
      ? { archive: archiveDetails.get(patient.id) ?? null }
      : {}),
    id: patient.id,
    linkedPatientIds: patient.linkedPatientIds,
    linkedPatientIdentities: patient.linkedPatientIdentities,
    name: fullName(patient),
    contactNumber: patient.contactNumber,
    email: patient.user.firebaseUid ? patient.user.email : null,
    hasOnlineAccount: Boolean(patient.user.firebaseUid),
    isInvitationEligible: isInvitationEligibleUser(patient.user),
    hasEmailInvitation: invitationStates.get(patient.id)?.hasEmailInvitation ?? false,
    canResendInvitation: invitationStates.get(patient.id)?.canResendInvitation ?? false,
    canRestoreInvitationEmail: invitationStates.get(patient.id)?.canRestoreInvitationEmail ?? false,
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
          name: formatDoctorName(appointment.doctor),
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
            name: formatDoctorName(patient.appointments[0].doctor),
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
    verifyPriorityInPerson: true,
  });
}

function staffAppointmentWhere(query) {
  const viewStatuses = appointmentViewStatuses[query.view];
  return {
    appointmentDate: query.date ? toDatabaseDate(query.date) : undefined,
    doctorId: query.doctorId,
    doctor: query.specialization
      ? { specialization: query.specialization }
      : undefined,
    source: query.source,
    bookingPath: query.bookingPath,
    patient: query.patient ? buildPatientSearchWhere(query.patient) : undefined,
    status: viewStatuses
      ? { in: query.status ? viewStatuses.filter((status) => status === query.status) : viewStatuses }
      : query.status,
  };
}

export async function listStaffVisitDates(query) {
  if (query.view === "QUEUE") {
    const patient = query.patient ? buildPatientSearchWhere(query.patient) : undefined;
    const sessions = await prisma.queueSession.groupBy({
      by: ["queueDate"],
      where: {
        doctorId: query.doctorId,
        doctor: query.specialization ? { specialization: query.specialization } : undefined,
        queues: { some: { patient, OR: [
          { status: { in: ["WAITING", "CALLED", "SERVING", "SKIPPED"] }, appointment: { bookingPath: "SCHEDULE" } },
          { status: { in: ["CALLED", "SERVING"] } },
        ] } },
      },
      orderBy: { queueDate: "asc" },
    });
    return sessions.map((session) => dateText(session.queueDate));
  }
  await expirePastAppointments({ doctorId: query.doctorId });
  const dates = await prisma.appointment.groupBy({
    by: ["appointmentDate"],
    where: staffAppointmentWhere({ ...query, date: undefined,
      view: query.view === "APPOINTMENTS" ? "ACTIVE" : "HISTORY",
      ...(query.view === "APPOINTMENTS" ? { bookingPath: "APPOINTMENT" } : {}),
    }),
    orderBy: { appointmentDate: "asc" },
  });
  return dates.map((row) => dateText(row.appointmentDate));
}

export async function listStaffAppointments(query) {
  await expirePastAppointments({ doctorId: query.doctorId });
  const where = staffAppointmentWhere(query);
  const include = {
    patient: true,
    doctor: true,
    queue: true,
    priorityRequest: true,
  };
  const appointments = await prisma.appointment.findMany({
    where,
    include,
    orderBy: query.view === "ACTIVE"
      ? [{ appointmentDate: "asc" }, { startTime: "asc" }, { id: "asc" }]
      : query.view === "HISTORY"
        ? [{ appointmentDate: "desc" }, { startTime: "desc" }, { createdAt: "desc" }, { id: "desc" }]
        : [{ createdAt: "desc" }, { id: "desc" }],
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
          ...(query.view
            ? { AND: [{ status: { in: ["PENDING", "CONFIRMED", "CHECKED_IN"] } }] }
            : { status: { in: ["PENDING", "CONFIRMED", "CHECKED_IN"] } }),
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

async function findQueueSessions(query) {
  const queueDate = query.date
    ? toDatabaseDate(query.date)
    : toDatabaseDate(getBusinessDateText());
  return prisma.queueSession.findMany({
    where: {
      queueDate,
      doctorId: query.doctorId,
      doctor: query.specialization ? { specialization: query.specialization } : undefined,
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
}

export async function listQueueSessions(query) {
  const sessions = await findQueueSessions(query);
  return sessions.map((session) => ({
    id: session.id,
    queueDate: dateText(session.queueDate),
    status: session.status,
    currentlyServingNumber: session.currentlyServingNumber,
    doctor: {
      id: session.doctor.id,
      name: formatDoctorName(session.doctor),
      specialization: session.doctor.specialization,
      roomNumber: session.doctor.roomNumber,
    },
    // Ordered before serialization so staff see the same lanes, interleaving
    // and positions as the secretary board. The previous local sort ignored
    // queue status entirely, so a completed entry could outrank a waiting one.
    entries: orderQueueBoard(session.queues, session).map((queue) => ({
      ...serializeQueue(queue),
      lane: queue.lane,
      boardPosition: queue.boardPosition,
    })),
  }));
}

export async function listStaffVisitMonitorQueues(query) {
  const sessions = await findQueueSessions(query);
  const serializeMonitorEntry = (queue) => ({
    id: queue.id,
    queueNumber: queue.appointment?.bookingPath === "APPOINTMENT" ? null : queue.queueNumber,
    status: queue.status,
    patient: {
      id: queue.patient.id,
      name: fullName(queue.patient),
      contactNumber: queue.patient.contactNumber,
    },
    priority: queue.priorityRequest
      ? { category: queue.priorityRequest.category, status: queue.priorityRequest.status }
      : null,
    lane: queue.lane,
    boardPosition: queue.boardPosition,
    appointment: queue.appointment ? {
      id: queue.appointment.id,
      appointmentDate: dateText(queue.appointment.appointmentDate),
      startTime: queue.appointment.startTime,
      endTime: queue.appointment.endTime,
      status: queue.appointment.status,
      source: queue.appointment.source,
      bookingPath: queue.appointment.bookingPath,
      reasonForVisit: queue.appointment.reasonForVisit,
      diagnosis: queue.appointment.diagnosis,
      cancellationReason: queue.appointment.cancellationReason,
    } : null,
  });
  return sessions.map((session) => {
    // Order the full board once, including any booked patient in consultation.
    const ordered = orderQueueBoard(session.queues, session);
    const current = ordered.find((queue) => ["CALLED", "SERVING"].includes(queue.status));
    return {
      id: session.id,
      queueDate: dateText(session.queueDate),
      status: session.status,
      doctor: {
        id: session.doctor.id,
        name: formatDoctorName(session.doctor),
        specialization: session.doctor.specialization,
        roomNumber: session.doctor.roomNumber,
      },
      currentPatient: current ? serializeMonitorEntry(current) : null,
      // Positions stay those of the complete board; booked visits never become
      // rows in the by-schedule queue or receive a displayed queue number.
      entries: ordered
        .filter((queue) => queue.appointment?.bookingPath === "SCHEDULE")
        .map(serializeMonitorEntry),
    };
  });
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
            await syncCompletedPatientHistory(transaction, queue.patientId, userId);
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
            data: {
              currentlyServingNumber: queue.queueNumber,
              ...(status === "CALLED" ? await priorityRotationForCall(transaction, queue) : {}),
            },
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
            userId: await patientAccountUserId(queue.patient, transaction),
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
  return prisma.$transaction(async (transaction) => {
    const request = await transaction.priorityRequest.create({
      data: {
        patientId: queue.patientId,
        appointmentId: queue.appointmentId,
        queueEntryId: queue.id,
        category: input.category,
      },
    });
    await transaction.auditTrail.create({
      data: {
        actorUserId: userId,
        action: "PRIORITY_REQUEST_CREATED",
        entityType: "PRIORITY_REQUEST",
        entityId: request.id,
        newValues: { category: request.category, status: request.status },
      },
    });
    await notifyPriorityRequestSubmitted(transaction, request.id);
    return request;
  });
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
    orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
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
  const updated = await runSerializableTransaction(prisma, async (transaction) => {
    const existing = await transaction.priorityRequest.findUnique({
      where: { id: requestId },
      include: { queue: { include: { appointment: true } } },
    });
    if (!existing) throw new AppError("Priority request not found.", 404);
    if (existing.status !== "PENDING") throw new AppError("This priority request has already been reviewed.", 409);
    if (existing.queueEntryId) await transaction.$queryRaw`
      SELECT "id" FROM "QueueEntry" WHERE "id" = ${existing.queueEntryId}::uuid FOR UPDATE
    `;
    const decision = await transaction.priorityRequest.updateMany({
      where: { id: requestId, status: "PENDING" },
      data: {
        status: input.status,
        verificationNote: input.verificationNote || null,
        verifiedById: userId,
        verifiedAt: new Date(),
      },
    });
    if (decision.count !== 1) throw new AppError("This priority request has already been reviewed.", 409);
    if (input.status === "APPROVED") await saveApprovedPriorityPlacement(transaction, existing.queue);
    return transaction.priorityRequest.findUniqueOrThrow({ where: { id: requestId } });
  });
  void triggerSmsDispatch();
  await logStaffAction(
    userId,
    "PRIORITY_REQUEST_VERIFIED",
    "PRIORITY_REQUEST",
    requestId,
    {
      category: updated.category,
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
