import { operationContext, operationNow } from "../config/operationContext.js";
import { formatDoctorName } from "../../../shared/doctorName.js";
import { doctorPictureMetadata } from "./doctorPicturePresentation.js";
import { notifyPriorityRequestSubmitted } from "./staffNotificationService.js";
import { patientAccountUserId } from "./patientRecordAccessService.js";
import { createHash } from "node:crypto";
import { prisma } from "../config/prisma.js";
import { resolveDoctorSpecialization, resolveDoctorSubSpecialization } from "./doctorSpecializationService.js";
import { priorityDocumentMetadata, readPriorityDocument } from "./priorityDocumentStorageService.js";
import { AppError } from "../common/utils/AppError.js";
import { cancellationReasonSchema } from "../common/validators/doctorModuleSchemas.js";
import {
  isSerializationConflict,
  lockUserForUpdate,
  runSerializableTransaction,
} from "../common/utils/transaction.js";
import {
  buildPatientSearchWhere,
  patientSearchTokens,
} from "../common/utils/patientSearch.js";
import { orderQueueBoard, priorityRotationForCall, queueLaneOf, saveApprovedPriorityPlacement } from "./queueOrderService.js";
import {
  listArchivedPatientIds,
  listArchivedPatients,
  restorePatient,
} from "./patientArchiveService.js";
import { registerWalkInVisit } from "./walkInService.js";
import {
  fingerprintAuditValue,
  auditRecordChange,
  shouldWriteRepeatedAudit,
  writeAuditTrail,
} from "./auditService.js";
import { getBusinessDateText, getBusinessTimeText } from "../common/utils/date.js";
import { toDatabaseDate } from "./doctorService.js";
import { cancelActiveQueueEntry, patientQueueStatusNotice } from "./queueService.js";
import { checkInAppointmentToQueue } from "./appointmentCheckInService.js";
import { callBookedAppointment } from "./appointmentCallService.js";
import { ensureConsultationCharge } from "./consultationBillingService.js";
import { autoCloseEndedQueueSessions } from "./queueSessionClosureService.js";
import { resolveClinicEndTime } from "./clinicEndTimeService.js";
import { findPatientDirectoryPage } from "./patientDirectoryPage.js";
import {
  canonicalPatientDirectoryWhere,
  matchingPatientRecordWhere,
  loadPatientDirectoryRecords,
} from "./patientDirectoryRecordsService.js";
import { syncCompletedPatientHistory } from "./patientHospitalHistoryService.js";
import { excusePatientNoShow, recordPatientNoShow } from "./patientAttendanceService.js";
import {
  enqueueDoctorCancellationSms,
  enqueueThirdInLineSms,
  isQueueThirdInLine,
  triggerSmsDispatch,
} from "./smsService.js";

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
// CHECKED_IN is a recovery state for records created before check-in and queue
// assignment became atomic. Confirmed appointments still await arrival.
const queueAssignableStatuses = ["CHECKED_IN"];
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
    bookingMethod: schedule.bookingMethod,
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

export function serializeDoctorAppointment(appointment) {
  return {
    id: appointment.id,
    createdAt: appointment.createdAt?.toISOString() ?? null,
    appointmentDate: dateText(appointment.appointmentDate),
    startTime: appointment.startTime,
    endTime: appointment.endTime,
    reasonForVisit: appointment.reasonForVisit,
    source: appointment.source,
    bookingPath: appointment.bookingPath,
    priority: appointment.priorityRequest ? {
      id: appointment.priorityRequest.id,
      category: appointment.priorityRequest.category,
      status: appointment.priorityRequest.status,
      document: priorityDocumentMetadata(appointment.priorityRequest),
    } : null,
    status: appointment.status,
    diagnosis: appointment.diagnosis,
    cancellationReason: appointment.cancellationReason,
    rejectionReason: appointment.rejectionReason,
    reviewedAt: appointment.reviewedAt?.toISOString() ?? null,
    confirmedAt: appointment.confirmedAt?.toISOString() ?? null,
    checkedInAt: appointment.checkedInAt?.toISOString() ?? null,
    patient: {
      id: appointment.patient.id,
      name: fullName(appointment.patient),
      contactNumber: appointment.patient.contactNumber,
      // Counter-created records carry a synthetic placeholder address.
      email: appointment.patient.user.firebaseUid
        ? appointment.patient.user.email
        : null,
    },
    queue: appointment.queue
      ? {
          id: appointment.queue.id,
          queueNumber: appointment.queue.queueNumber,
          status: appointment.queue.status,
          calledAt: appointment.queue.calledAt?.toISOString() ?? null,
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
    email: patient.user.firebaseUid ? patient.user.email : null,
    hasOnlineAccount: Boolean(patient.user.firebaseUid),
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
          bookingPath: latestAppointment.bookingPath,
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
    profilePicture: doctorPictureMetadata(doctor),
    profilePictureRevision: doctor.profilePictureRevision ?? 0,
    email: doctor.user.email,
    firstName: doctor.firstName,
    middleName: doctor.middleName ?? "",
    lastName: doctor.lastName,
    suffix: doctor.suffix ?? "",
    contactNumber: doctor.contactNumber,
    licenseNumber: doctor.licenseNumber,
    specialization: doctor.specialization,
    subSpecialization: doctor.subSpecialization ?? null,
    roomNumber: doctor.roomNumber ?? "",
    secretaryName: doctor.secretaryName ?? "",
    secretaryContactNumber: doctor.secretaryContactNumber ?? "",
    bio: doctor.bio ?? "",
    isAcceptingAppointments: doctor.isAcceptingAppointments,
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
    position: secretary.position === "Doctor Secretary" ? "Secretary" : secretary.position,
    isActive: secretary.isActive,
    assignedDoctor: {
      id: secretary.assignedDoctor.id,
      name: formatDoctorName(secretary.assignedDoctor),
      specialization: secretary.assignedDoctor.specialization,
      subSpecialization: secretary.assignedDoctor.subSpecialization ?? null,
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
    bookingMethod: input.bookingMethod ?? "SCHEDULE",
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
      const specialization = user.role.code === "DOCTOR" && user.doctor
        ? await resolveDoctorSpecialization(input.specialization, user.doctor.specialization, transaction)
        : input.specialization;
      await transaction.user.update({
        where: { id: userId },
        data: { email: input.email },
      });

      if (user.role.code === "DOCTOR" && user.doctor) {
        const updatedDoctor = await transaction.doctor.update({
          where: { id: user.doctor.id },
          data: {
            firstName: input.firstName,
            middleName: input.middleName || null,
            lastName: input.lastName,
            suffix: input.suffix || null,
            contactNumber: input.contactNumber,
            specialization,
            subSpecialization: await resolveDoctorSubSpecialization(specialization, input.subSpecialization, user.doctor, transaction),
            roomNumber: input.roomNumber || null,
            secretaryName: input.secretaryName || null,
            secretaryContactNumber: input.secretaryContactNumber || null,
            bio: input.bio || null,
            isAcceptingAppointments: input.isAcceptingAppointments,
          },
        });
        await auditRecordChange({ database: transaction, actorUserId: userId, action: "DOCTOR_PROFILE_UPDATED", entityType: "DOCTOR", entityId: user.doctor.id,
          before: { ...user.doctor, email: user.email }, after: { ...updatedDoctor, email: input.email },
          fields: ["firstName", "middleName", "lastName", "suffix", "email", "contactNumber", "specialization", "subSpecialization", "roomNumber", "secretaryName", "secretaryContactNumber", "bio", "isAcceptingAppointments"] });
        return;
      }

      if (user.role.code === "DOCTOR_SECRETARY" && user.doctorSecretary) {
        const updatedSecretary = await transaction.doctorSecretary.update({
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
        await auditRecordChange({ database: transaction, actorUserId: userId, action: "SECRETARY_PROFILE_UPDATED", entityType: "DOCTOR_SECRETARY", entityId: user.doctorSecretary.id,
          before: { ...user.doctorSecretary, email: user.email }, after: { ...updatedSecretary, email: input.email },
          fields: ["firstName", "middleName", "lastName", "suffix", "email", "contactNumber", "position"] });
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

async function lockDoctorSchedules(transaction, doctorId) {
  await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('e-opd:doctor-schedules'), hashtext(${doctorId}))::text`;
}

async function ensureNoScheduleConflict(doctorId, input, excludedId, database) {
  if (!input.isActive) {
    return;
  }

  const conflict = await database.doctorSchedule.findFirst({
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
    const day = input.dayOfWeek.charAt(0) + input.dayOfWeek.slice(1).toLowerCase();
    throw new AppError(
      `${day} ${input.startTime}-${input.endTime} overlaps existing clinic hours. Choose another time or date range.`,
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
  const [schedule] = await createDoctorSchedulesBatch(userId, [rawInput], { replacementAware: false });
  return schedule;
}

const lastScheduleDate = new Date("9999-12-31T00:00:00.000Z");

function scheduleDateOffset(date, days) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

function scheduleReplacementToken(doctorId, inputs, existing) {
  return createHash("sha256").update(JSON.stringify({ doctorId, inputs,
    existing: existing.map((schedule) => ({ ...serializeSchedule(schedule), updatedAt: schedule.updatedAt })),
  })).digest("hex");
}

function validateBatchSessions(inputs) {
  for (let index = 0; index < inputs.length; index += 1) {
    const input = inputs[index];
    if (!input.isActive) continue;
    const conflict = inputs.slice(0, index).some((other) => other.isActive &&
      other.dayOfWeek === input.dayOfWeek && other.startTime < input.endTime &&
      other.endTime > input.startTime && other.effectiveFrom <= (input.effectiveUntil ?? lastScheduleDate) &&
      (other.effectiveUntil ?? lastScheduleDate) >= input.effectiveFrom);
    if (conflict) throw new AppError("The new clinic sessions overlap. Adjust their hours before saving.", 409);
  }
}

async function replaceExistingScheduleRanges(transaction, doctorId, inputs, replacementToken, actorUserId) {
  const ranges = [...new Map(inputs.map((input) => [input.dayOfWeek, input])).values()];
  const existing = await transaction.doctorSchedule.findMany({
    where: { doctorId, OR: ranges.map((range) => ({
      dayOfWeek: range.dayOfWeek,
      effectiveFrom: { lte: range.effectiveUntil ?? lastScheduleDate },
      OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: range.effectiveFrom } }],
    })) },
    orderBy: { id: "asc" },
  });
  if (!existing.length && !replacementToken) return [];
  const expectedToken = scheduleReplacementToken(doctorId, inputs, existing);
  if (replacementToken !== expectedToken) {
    throw new AppError(replacementToken
      ? "Clinic hours changed. Review the updated schedule before continuing."
      : "These days already have clinic hours. Review them before replacing the schedule.", 409, {
      code: "SCHEDULE_REPLACEMENT_REQUIRED", replacementToken: expectedToken,
      schedules: existing.map(serializeSchedule), changed: Boolean(replacementToken),
    });
  }

  const remainders = existing.flatMap((schedule) => {
    const range = ranges.find((input) => input.dayOfWeek === schedule.dayOfWeek);
    const { id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...data } = schedule;
    const preserved = [];
    if (schedule.effectiveFrom < range.effectiveFrom) {
      preserved.push({ sourceScheduleId: schedule.id, data: { ...data, effectiveUntil: scheduleDateOffset(range.effectiveFrom, -1) } });
    }
    if (range.effectiveUntil && range.effectiveUntil < lastScheduleDate &&
      (!schedule.effectiveUntil || schedule.effectiveUntil > range.effectiveUntil)) {
      preserved.push({ sourceScheduleId: schedule.id, data: { ...data, effectiveFrom: scheduleDateOffset(range.effectiveUntil, 1) } });
    }
    return preserved;
  });
  const appointments = await transaction.appointment.findMany({
    where: { scheduleId: { in: existing.map((schedule) => schedule.id) } },
    select: { id: true, scheduleId: true, appointmentDate: true, startTime: true, endTime: true },
  });
  // Bookings inside the replaced period retain their snapshots with the existing
  // optional SetNull relation. Outside bookings are rebound to the preserved
  // segment so schedule-scoped cancellation still finds them.
  await transaction.doctorSchedule.deleteMany({ where: { id: { in: existing.map((schedule) => schedule.id) } } });
  for (const schedule of existing) await auditRecordChange({ database: transaction, actorUserId,
    action: "DOCTOR_SCHEDULE_REPLACED", entityType: "DOCTOR_SCHEDULE", entityId: schedule.id,
    before: serializeSchedule(schedule), after: null, fields: Object.keys(serializeSchedule(schedule)), reason: "Clinic hours replaced after review." });
  for (const remainder of remainders) {
    const preserved = await transaction.doctorSchedule.create({ data: remainder.data });
    const appointmentIds = appointments.filter((appointment) =>
      appointment.scheduleId === remainder.sourceScheduleId &&
      appointment.appointmentDate >= preserved.effectiveFrom &&
      (!preserved.effectiveUntil || appointment.appointmentDate <= preserved.effectiveUntil),
    ).map((appointment) => appointment.id);
    if (appointmentIds.length) await transaction.appointment.updateMany({
      where: { id: { in: appointmentIds } }, data: { scheduleId: preserved.id },
    });
  }
  return appointments;
}

export async function createDoctorSchedulesBatch(userId, rawSchedules, { replacementToken, replacementAware = true } = {}) {
  const doctor = await getDoctorForUser(userId);
  const inputs = rawSchedules.map(normalizeScheduleInput);
  validateBatchSessions(inputs);
  try {
    const schedules = await runSerializableTransaction(prisma, async (transaction) => {
      // All schedule writes use this lock, including single-day edits. The
      // transaction sees earlier inserts in this batch, so an overlap anywhere
      // in the selected week rolls back every newly created session.
      await lockDoctorSchedules(transaction, doctor.id);
      const previousAppointments = replacementAware
        ? await replaceExistingScheduleRanges(transaction, doctor.id, inputs, replacementToken, userId)
        : [];
      const created = [];
      for (const input of inputs) {
        await ensureNoScheduleConflict(doctor.id, input, undefined, transaction);
        created.push(await transaction.doctorSchedule.create({
          data: { doctorId: doctor.id, createdById: userId, ...input },
        }));
      }
      for (const schedule of created) {
          await auditRecordChange({ database: transaction, actorUserId: userId, action: "DOCTOR_SCHEDULE_CREATED", entityType: "DOCTOR_SCHEDULE", entityId: schedule.id,
            before: null, after: schedule, fields: ["doctorId", "dayOfWeek", "startTime", "endTime", "patientBookingOpensAt", "bookingMethod", "slotDurationMinutes", "maxPatients", "effectiveFrom", "effectiveUntil", "isActive"] });
        const appointmentIds = previousAppointments.filter((appointment) =>
          dayOfWeekByIndex[appointment.appointmentDate.getUTCDay()] === schedule.dayOfWeek &&
          appointment.appointmentDate >= schedule.effectiveFrom &&
          (!schedule.effectiveUntil || appointment.appointmentDate <= schedule.effectiveUntil) &&
          appointment.startTime >= schedule.startTime && appointment.endTime <= schedule.endTime,
        ).map((appointment) => appointment.id);
        if (appointmentIds.length) await transaction.appointment.updateMany({
          where: { id: { in: appointmentIds }, scheduleId: null }, data: { scheduleId: schedule.id },
        });
      }
      return created;
    });
    return schedules.map(serializeSchedule);
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError("This schedule already exists.", 409);
    }
    throw error;
  }
}

export async function updateDoctorSchedule(userId, scheduleId, rawInput) {
  const doctor = await getDoctorForUser(userId);
  const input = normalizeScheduleInput(rawInput);
  try {
    const schedule = await runSerializableTransaction(prisma, async (transaction) => {
      await lockDoctorSchedules(transaction, doctor.id);
      const existing = await transaction.doctorSchedule.findFirst({
        where: { id: scheduleId, doctorId: doctor.id },
      });
      if (!existing) throw new AppError("Schedule not found.", 404);
      await ensureNoScheduleConflict(doctor.id, input, scheduleId, transaction);
      const updated = await transaction.doctorSchedule.update({
        where: { id: scheduleId },
        data: input,
      });
      await auditRecordChange({ database: transaction, actorUserId: userId, action: "DOCTOR_SCHEDULE_UPDATED", entityType: "DOCTOR_SCHEDULE", entityId: scheduleId,
        before: existing, after: updated, fields: Object.keys(input) });
      return updated;
    });
    return serializeSchedule(schedule);
  } catch (error) {
    if (error.code === "P2002") throw new AppError("This schedule already exists.", 409);
    throw error;
  }
}

export async function deleteDoctorSchedule(userId, scheduleId) {
  const doctor = await getDoctorForUser(userId);
  const schedule = await prisma.doctorSchedule.findFirst({
    where: { id: scheduleId, doctorId: doctor.id },
  });

  if (!schedule) {
    throw new AppError("Schedule not found.", 404);
  }

  const deleted = await prisma.$transaction(async transaction => {
    const result = await transaction.doctorSchedule.delete({ where: { id: scheduleId } });
    await auditRecordChange({ database: transaction, actorUserId: userId, action: "DOCTOR_SCHEDULE_DELETED", entityType: "DOCTOR_SCHEDULE", entityId: scheduleId,
      before: schedule, after: null, fields: ["doctorId", "dayOfWeek", "startTime", "endTime", "bookingMethod", "maxPatients", "effectiveFrom", "effectiveUntil"] });
    return result;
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
  return saveDoctorUnavailability(userId, doctor, input);
}

async function saveDoctorUnavailability(userId, doctor, input) {
  const reason = cancellationReasonSchema.parse(input.reason);
  if (input.exceptionDate < getBusinessDateText()) {
    throw new AppError("Unavailable periods cannot be added in the past.", 400);
  }

  const exceptionDate = toDatabaseDate(input.exceptionDate);
  const startTime = input.startTime || null;
  const endTime = input.endTime || null;

  let result;
  try {
    result = await runSerializableTransaction(prisma, async (transaction) => {
      const duplicate = await transaction.scheduleException.findFirst({
        where: { doctorId: doctor.id, exceptionDate, type: "UNAVAILABLE", startTime, endTime },
        select: { id: true },
      });
      if (duplicate) throw new AppError("This unavailable period already exists.", 409);

      const exception = await transaction.scheduleException.create({
      data: {
        doctorId: doctor.id,
        exceptionDate,
        type: "UNAVAILABLE",
        startTime,
        endTime,
        reason,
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
            select: { id: true, userId: true, contactNumber: true },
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
      const transition = await transaction.appointment.updateMany({
        where: {
          id: appointment.id,
          doctorId: doctor.id,
          status: { in: cancellableStatuses },
        },
        data: {
          status: "CANCELLED",
          cancellationReason: reason,
          cancelledById: userId,
          cancelledAt: operationNow(),
        },
      });
      if (transition.count !== 1) {
        throw new AppError(
          "An appointment changed while the unavailable period was being saved. Refresh the schedule.",
          409,
        );
      }

      await cancelActiveQueueEntry(transaction, appointment.queue);

      await transaction.notification.create({
        data: {
          userId: await patientAccountUserId(appointment.patient, transaction),
          appointmentId: appointment.id,
          queueEntryId: appointment.queue?.id ?? null,
          type: "DOCTOR_CANCELLATION",
          channel: "IN_APP",
          status: "SENT",
          title: "Doctor schedule cancellation",
          message: `Your appointment on ${appointmentWhen(appointment, input.exceptionDate)} was cancelled because the doctor is unavailable. Reason: ${reason}`,
          sentAt: operationNow(),
        },
      });

      await enqueueDoctorCancellationSms(transaction, {
        appointment,
        appointmentWhen: appointmentWhen(appointment, input.exceptionDate),
        cancellationReason: reason,
      });
      await writeAuditTrail({ database: transaction, actorUserId: userId, action: "APPOINTMENT_CANCELLED", entityType: "APPOINTMENT", entityId: appointment.id,
        oldValues: { status: appointment.status }, newValues: { status: "CANCELLED" }, reason });
    }

      await writeAuditTrail({ database: transaction, actorUserId: userId, action: "DOCTOR_UNAVAILABILITY_CREATED", entityType: "SCHEDULE_EXCEPTION", entityId: exception.id,
        newValues: { doctorId: doctor.id, exceptionDate, startTime, endTime, cancelledCount: affected.length }, reason });
      return {
        exception: serializeException(exception),
        cancelledAppointments: affected.length,
      };
    });
  } catch (error) {
    if (error.code === "P2034") {
      throw new AppError(
        "An appointment changed while the unavailable period was being saved. Refresh the schedule.",
        409,
      );
    }
    throw error;
  }
  void triggerSmsDispatch();
  return result;
}

export async function cancelDoctorAppointmentsByDate(userId, input) {
  const reason = cancellationReasonSchema.parse(input.reason);
  const doctor = await getDoctorForUser(userId);
  if (input.appointmentDate < getBusinessDateText()) {
    throw new AppError("Appointments cannot be cancelled for a past date.", 400);
  }

  const appointmentDate = toDatabaseDate(input.appointmentDate);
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

    if (!input.bookingPath) {
      const result = await saveDoctorUnavailability(userId, doctor, {
        exceptionDate: input.appointmentDate,
        reason,
      });
      return { ...result, clinicDateCancelled: true };
    }
  }

  const cancelledAt = operationNow();
  let cancelledAppointments;
  try {
    cancelledAppointments = await runSerializableTransaction(
      prisma,
      async (transaction) => {
        const appointments = await transaction.appointment.findMany({
          where: {
            doctorId: doctor.id,
            appointmentDate,
            scheduleId: input.scheduleId,
            bookingPath: input.bookingPath,
            status: { in: cancellableStatuses },
          },
          include: {
            patient: {
              select: {
                userId: true,
                contactNumber: true,
              },
            },
            queue: true,
          },
          orderBy: [{ startTime: "asc" }],
        });

        for (const appointment of appointments) {
          const transition = await transaction.appointment.updateMany({
            where: {
              id: appointment.id,
              doctorId: doctor.id,
              status: appointment.status,
            },
            data: {
              status: "CANCELLED",
              cancellationReason: reason,
              cancelledById: userId,
              cancelledAt,
            },
          });
          if (transition.count !== 1) {
            throw new AppError(
              "An appointment changed while the clinic list was being cancelled. Refresh the appointment list.",
              409,
            );
          }

          await cancelActiveQueueEntry(transaction, appointment.queue);

          await transaction.notification.create({
            data: {
              userId: await patientAccountUserId(appointment.patient, transaction),
              appointmentId: appointment.id,
              queueEntryId: appointment.queue?.id ?? null,
              type: "DOCTOR_CANCELLATION",
              channel: "IN_APP",
              status: "SENT",
              title: "Appointment cancelled by doctor",
              message: `Your appointment on ${appointmentWhen(appointment, input.appointmentDate)} was cancelled. Reason: ${reason}`,
              sentAt: cancelledAt,
            },
          });

          await enqueueDoctorCancellationSms(transaction, {
            appointment,
            appointmentWhen: appointmentWhen(
              appointment,
              input.appointmentDate,
            ),
            cancellationReason: reason,
          });
          await writeAuditTrail({ database: transaction, actorUserId: userId, action: "APPOINTMENT_CANCELLED", entityType: "APPOINTMENT", entityId: appointment.id,
            oldValues: { status: appointment.status }, newValues: { status: "CANCELLED" }, reason });
        }

        return appointments.length;
      },
    );
  } catch (error) {
    if (error.code === "P2034") {
      throw new AppError(
        "An appointment changed while the clinic list was being cancelled. Refresh the appointment list.",
        409,
      );
    }
    throw error;
  }

  if (cancelledAppointments > 0) {
    void triggerSmsDispatch();
  }
  return { cancelledAppointments };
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

  await prisma.$transaction(async transaction => {
    await transaction.scheduleException.delete({ where: { id: exceptionId } });
    await writeAuditTrail({ database: transaction, actorUserId: userId, action: "DOCTOR_UNAVAILABILITY_REMOVED", entityType: "SCHEDULE_EXCEPTION", entityId: exceptionId,
      oldValues: { doctorId: doctor.id, exceptionDate: exception.exceptionDate, startTime: exception.startTime, endTime: exception.endTime } });
  });
}

async function listDoctorQueueHistory(doctorId, query, currentDateText) {
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 10;
  const byDay = query.view === "QUEUE_HISTORY_DAY";
  if (byDay && query.date > currentDateText) {
    throw new AppError("Select today or an earlier visit date for queue history.", 400);
  }
  const dateLimit = toDatabaseDate(currentDateText);
  const searchTokens = query.search?.trim().split(/\s+/u).filter(Boolean) ?? [];
  const historyScope = {
    doctorId,
    bookingPath: "SCHEDULE",
    status: { in: closedAppointmentStatuses },
  };
  const where = {
    ...historyScope,
    status: {
      ...historyScope.status,
      ...(query.status ? { equals: query.status } : {}),
    },
    appointmentDate: {
      lte: dateLimit,
      ...(query.date ? { equals: toDatabaseDate(query.date) } : {}),
    },
    ...(searchTokens.length ? {
      patient: {
        AND: searchTokens.map((token) => ({
          OR: ["firstName", "middleName", "lastName", "suffix"].map((field) => ({
            [field]: { contains: token, mode: "insensitive" },
          })),
        })),
      },
    } : {}),
  };
  return prisma.$transaction(async (database) => {
    let navigation;
    if (byDay) {
      const findVisitDate = async (direction, bounds = {}) => {
        const match = await database.appointment.findFirst({
          where: { ...historyScope, appointmentDate: { lte: dateLimit, ...bounds } },
          select: { appointmentDate: true },
          orderBy: { appointmentDate: direction },
        });
        return match?.appointmentDate ?? null;
      };
      const visitDate = where.appointmentDate.equals ?? await findVisitDate("desc");
      if (!visitDate) {
        return {
          appointments: [],
          summary: { total: 0 },
          pageInfo: { page, pageSize, total: 0, pageCount: 1 },
          visitDate: null,
          previousVisitDate: null,
          nextVisitDate: null,
        };
      }
      where.appointmentDate.equals = visitDate;
      const previous = await findVisitDate("desc", { lt: visitDate });
      const next = query.date ? await findVisitDate("asc", { gt: visitDate }) : null;
      navigation = {
        visitDate: dateText(visitDate),
        previousVisitDate: previous && dateText(previous),
        nextVisitDate: next && dateText(next),
      };
    }
    const counts = await database.appointment.groupBy({ by: ["status"], where, _count: { _all: true } });
    const appointments = await database.appointment.findMany({
      where,
      include: {
        patient: { include: { user: true } },
        queue: { include: { priorityRequest: true, queueSession: true } },
        priorityRequest: true,
      },
      orderBy: [
        byDay ? { queue: { queueNumber: "asc" } } : { appointmentDate: "desc" },
        { createdAt: "desc" },
        { id: "desc" },
      ],
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    const summary = counts.reduce((result, group) => {
      result[group.status] = group._count._all;
      result.total += group._count._all;
      return result;
    }, { total: 0 });
    return {
      appointments: appointments.map(serializeDoctorAppointment),
      summary,
      pageInfo: { page, pageSize, total: summary.total, pageCount: Math.max(1, Math.ceil(summary.total / pageSize)) },
      ...navigation,
    };
  }, { isolationLevel: "RepeatableRead" });
}

async function isClinicDateCancelled(database, doctorId, exceptionDate) {
  return Boolean(await database.scheduleException.findFirst({
    where: { doctorId, exceptionDate, type: "UNAVAILABLE", startTime: null, endTime: null },
    select: { id: true },
  }));
}

export async function listDoctorAppointments(userId, query) {
  const doctor = await getDoctorForUser(userId);
  await autoCloseEndedQueueSessions({ doctorId: doctor.id });
  const currentDateText = getBusinessDateText();
  if (["QUEUE_HISTORY", "QUEUE_HISTORY_DAY"].includes(query.view)) {
    return listDoctorQueueHistory(doctor.id, query, currentDateText);
  }
  const isHistoryView = query.view === "HISTORY";
  const isTodayView = query.view === "TODAY";
  if (isHistoryView && query.date && query.date >= currentDateText) {
    throw new AppError("Select a date before today for appointment history.", 400);
  }
  const statusFilter = query.status
      ? query.status
      : query.scope === "ACTIVE"
        ? { in: activeAppointmentWorklistStatuses }
        : query.scope === "CLOSED"
          ? { in: closedAppointmentStatuses }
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
      priorityRequest: true,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });

  const summary = appointments.reduce(
    (counts, appointment) => {
      counts.total += 1;
      counts[appointment.status] = (counts[appointment.status] ?? 0) + 1;
      return counts;
    },
    { total: 0 },
  );

  /* Lane and board position are resolved here, over the whole fetched set, so
   * the client renders the order instead of recomputing it. The secretary board
   * used to keep its own copy of this sort, which is exactly how the four
   * implementations drifted apart. */
  const sessionEntries = new Map();
  for (const appointment of appointments) {
    if (!appointment.queue) continue;
    const sessionId = appointment.queue.queueSessionId;
    if (!sessionEntries.has(sessionId)) sessionEntries.set(sessionId, []);
    sessionEntries.get(sessionId).push({ ...appointment.queue, appointment });
  }
  const boardByQueueId = new Map(
    [...sessionEntries.values()].flatMap((entries) =>
      orderQueueBoard(entries, entries[0].queueSession).map((entry) => [entry.id, entry]),
    ),
  );

  const includeQueueSession = Boolean(query.date && !query.view);
  const [queueSession, clinicDateCancelled] = includeQueueSession
    ? await Promise.all([prisma.queueSession.findUnique({
        where: { doctorId_queueDate: { doctorId: doctor.id, queueDate: appointmentDate } },
        select: { id: true, status: true, currentlyServingNumber: true, doctorId: true, queueDate: true },
      }), isClinicDateCancelled(prisma, doctor.id, appointmentDate)])
    : [null, false];

  return {
    ...(includeQueueSession && {
      queueSession: queueSession ? { ...queueSession, queueDate: dateText(queueSession.queueDate) } : null,
      clinicDateCancelled,
    }),
    appointments: appointments.map((appointment) => {
      const serialized = serializeDoctorAppointment(appointment);
      const board = appointment.queue
        ? boardByQueueId.get(appointment.queue.id)
        : null;

      if (!board) {
        return serialized;
      }

      return {
        ...serialized,
        queue: {
          ...serialized.queue,
          lane: board.lane,
          boardPosition: board.boardPosition,
        },
      };
    }),
    summary,
  };
}

export async function recordDoctorAppointmentDiagnosis(
  userId,
  appointmentId,
  input,
) {
  const updatesDiagnosis = input.diagnosis !== undefined;
  const diagnosis = typeof input.diagnosis === "string" ? input.diagnosis.trim() : "";
  if (input.finishConsultation) {
    const actor = await prisma.user.findUnique({ where: { id: userId }, select: { role: { select: { code: true } } } });
    if (actor?.role.code !== "DOCTOR") {
      throw new AppError("Only the doctor can finish this consultation.", 403);
    }
  }
  if ((!input.finishConsultation || updatesDiagnosis) && (diagnosis.length < 3 || diagnosis.length > 1000)) {
    throw new AppError("Enter a diagnosis of 3 to 1,000 characters.", 400);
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

  if (
    appointment.status !== "IN_CONSULTATION" ||
    appointment.queue?.status !== "SERVING"
  ) {
    throw new AppError(
      input.finishConsultation
        ? "Only the consultation currently in progress can be finished."
        : "Diagnosis can only be recorded for the patient currently being served.",
      409,
    );
  }

  const updated = await runSerializableTransaction(prisma, async (transaction) => {
    const completedAt = input.finishConsultation ? operationNow() : null;
    if (input.finishConsultation) {
      // Queue-first locking matches clinic closure and other consultation actions.
      const finishedQueue = await transaction.queue.updateMany({
        where: { id: appointment.queue.id, appointmentId: appointment.id, status: "SERVING", appointment: { is: { doctorId: doctor.id, status: "IN_CONSULTATION" } } },
        data: { status: "COMPLETED", completedAt },
      });
      if (finishedQueue.count !== 1) {
        throw new AppError("This consultation changed. Refresh the appointment list.", 409);
      }
    }
    const transition = await transaction.appointment.updateMany({
      where: {
        id: appointment.id,
        doctorId: doctor.id,
        status: "IN_CONSULTATION",
        queue: { is: { status: input.finishConsultation ? "COMPLETED" : "SERVING" } },
      },
      data: {
        ...(updatesDiagnosis ? { diagnosis } : {}),
        ...(input.finishConsultation ? { status: "COMPLETED", completedAt } : {}),
      },
    });
    if (transition.count !== 1) {
      throw new AppError("Diagnosis can only be recorded for the patient currently being served.", 409);
    }
    if (input.finishConsultation) {
      await transaction.queueSession.updateMany({
        where: { id: appointment.queue.queueSessionId, currentlyServingNumber: appointment.queue.queueNumber },
        data: { currentlyServingNumber: null },
      });
      await syncCompletedPatientHistory(transaction, appointment.patientId, userId);
      await ensureConsultationCharge(transaction, userId, appointment.id);
      await transaction.notification.create({ data: {
        userId: await patientAccountUserId(appointment.patient, transaction), appointmentId: appointment.id, queueEntryId: appointment.queue.id,
        type: "QUEUE_UPDATE", channel: "IN_APP", status: "SENT", sentAt: completedAt,
        ...patientQueueStatusNotice({ ...appointment.queue, appointment }, "COMPLETED", doctor.roomNumber),
      } });
      await transaction.auditTrail.create({ data: {
        actorUserId: userId, action: "QUEUE_STATUS_CHANGED", entityType: "QUEUE", entityId: appointment.queue.id,
        newValues: { from: "SERVING", to: "COMPLETED", doctorId: doctor.id, appointmentId: appointment.id },
      } });
    }
    const savedAppointment = await transaction.appointment.findUniqueOrThrow({
      where: { id: appointment.id },
      include: {
        patient: { include: { user: true } },
        queue: true,
      },
    });

    if (updatesDiagnosis) {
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
    }

    return savedAppointment;
  });

  return serializeDoctorAppointment(updated);
}

export async function assignSecretaryAppointmentToQueue(userId, appointmentId, { callPatient = false } = {}) {
  const reviewer = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: { select: { code: true } } },
  });

  if (reviewer?.role.code !== "DOCTOR_SECRETARY") {
    throw new AppError(callPatient
      ? "Only the Secretary can call this patient."
      : "Only the Secretary can check in this patient.", 403);
  }

  const doctor = await getDoctorForUser(userId);
  let updated;
  try {
    updated = await runSerializableTransaction(
      prisma,
      async (transaction) => {
        const appointment = await transaction.appointment.findFirst({
          where: { id: appointmentId, doctorId: doctor.id },
          include: {
            patient: { include: { user: true } },
            queue: true,
          },
        });

        if (!appointment) {
          throw new AppError("Appointment not found.", 404);
        }

        if (callPatient) {
          await callBookedAppointment(transaction, userId, appointment, doctor);
          return transaction.appointment.findUniqueOrThrow({
            where: { id: appointment.id },
            include: { patient: { include: { user: true } }, queue: true },
          });
        }

        if (appointment.status === "IN_QUEUE" && appointment.queue) {
          return appointment;
        }

        if (!["CONFIRMED", "CHECKED_IN"].includes(appointment.status)) {
          throw new AppError(
            "Only confirmed appointments can be checked in.",
            409,
          );
        }

        if (dateText(appointment.appointmentDate) !== getBusinessDateText()) {
          throw new AppError(
            "Patients can only be checked in on the appointment date.",
            409,
          );
        }

        const queue = await checkInAppointmentToQueue(
          transaction,
          userId,
          appointment,
        );

        await transaction.auditTrail.create({
          data: {
            actorUserId: userId,
            action: "APPOINTMENT_CHECKED_IN",
            entityType: "QUEUE",
            entityId: queue.id,
            newValues: {
              appointmentId,
              queueNumber: queue.queueNumber,
              doctorId: doctor.id,
              checkedInAt: queue.checkedInAt.toISOString(),
            },
          },
        });

        return transaction.appointment.findUniqueOrThrow({
          where: { id: appointment.id },
          include: {
            patient: { include: { user: true } },
            queue: true,
          },
        });
      },
      { retryCodes: ["P2034", "P2002"] },
    );
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError("This appointment is already registered at the clinic.", 409);
    }
    if (isSerializationConflict(error)) {
      throw new AppError(
        "This appointment changed. Refresh the appointment list.",
        409,
      );
    }
    throw error;
  }
  void triggerSmsDispatch();
  return serializeDoctorAppointment(updated);
}

export async function autoAssignSecretaryQueueNumbers(userId, input) {
  const reviewer = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: { select: { code: true } } },
  });

  if (reviewer?.role.code !== "DOCTOR_SECRETARY") {
    throw new AppError("Only the Secretary can assign queue numbers.", 403);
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
    assignedAppointmentIds = await runSerializableTransaction(
      prisma,
      async (transaction) => {
        const ids = [];

        // Preserve queue-number order below while acquiring every patient
        // lock in stable account-id order across concurrent bulk operations.
        const patients = await transaction.patient.findMany({
          where: { id: { in: readyAppointments.map((item) => item.patientId) } },
          select: { userId: true },
        });
        for (const userIdToLock of [...new Set(patients.map((item) => item.userId))].sort()) {
          await lockUserForUpdate(transaction, userIdToLock);
        }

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

          const queue = await checkInAppointmentToQueue(
            transaction,
            userId,
            freshAppointment,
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
      },
      { retryCodes: ["P2034", "P2002"] },
    );
  } catch (error) {
    if (error.code === "P2002") {
      throw new AppError("One or more appointments already have queue numbers.", 409);
    }
    if (isSerializationConflict(error)) {
      throw new AppError(
        "The appointment list changed while queue numbers were assigned. Refresh the queue.",
        409,
      );
    }
    throw error;
  }
  void triggerSmsDispatch();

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
  { confirmAbsence = false, reason } = {},
) {
  const cancellationReason = status === "CANCELLED" ? cancellationReasonSchema.parse(reason) : null;
  const isFinishing = status === "COMPLETED";
  if (isFinishing || confirmAbsence) {
    const actor = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: { select: { code: true } } },
    });
    if (actor?.role.code !== "DOCTOR_SECRETARY") {
      throw new AppError(isFinishing ? "Only the Secretary can finish a visit from the queue." : "Only the Secretary can confirm a no-show from the queue.", 403);
    }
  }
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

  const isOnlineSchedule = queue.appointment?.bookingPath === "SCHEDULE" && queue.appointment.source === "ONLINE";
  const now = operationNow();
  if (confirmAbsence && (status !== "SKIPPED" || !isOnlineSchedule || queue.status !== "CALLED" ||
      queue.appointment.status !== "IN_QUEUE" || !queue.calledAt || queue.calledAt > now || queue.serviceStartedAt ||
      dateText(queue.queueSession.queueDate) !== getBusinessDateText(now) ||
      dateText(queue.appointment.appointmentDate) !== getBusinessDateText(now))) {
    throw new AppError("Only a called online clinic visit can be confirmed as a no-show on its visit date.", 409);
  }

  if (isFinishing && queue.appointment?.status !== "IN_CONSULTATION") {
    throw new AppError("Only a consultation in progress can be finished.", 409);
  }

  const isBookedAppointment = queue.appointment?.bookingPath === "APPOINTMENT";
  if (isBookedAppointment) {
    const actor = await prisma.user.findUnique({ where: { id: userId }, select: { role: { select: { code: true } } } });
    if (actor?.role.code !== "DOCTOR_SECRETARY") {
      throw new AppError("Only the Secretary can manage this appointment's clinic actions.", 403);
    }
    if (status === "CALLED") {
      const appointment = await assignSecretaryAppointmentToQueue(userId, queue.appointmentId, { callPatient: true });
      return { id: appointment.queue.id, queueNumber: appointment.queue.queueNumber, status: appointment.queue.status };
    }
    if (status === "SERVING") {
      const today = getBusinessDateText();
      if (dateText(queue.appointment.appointmentDate) !== today || dateText(queue.queueSession.queueDate) !== today) {
        throw new AppError("Patients can only be served on their appointment date.", 409);
      }
      if (queue.queueSession.status !== "OPEN") {
        throw new AppError("The clinic must be open before starting a consultation.", 409);
      }
      if (queue.status !== "CALLED" || queue.appointment.status !== "IN_QUEUE") {
        throw new AppError("Call the patient before starting the consultation.", 409);
      }
    }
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
    queueData.calledAt = operationNow();
    appointmentData.status = "IN_QUEUE";
  }
  if (status === "SERVING") {
    queueData.serviceStartedAt = operationNow();
    appointmentData.status = "IN_CONSULTATION";
  }
  if (isFinishing) {
    const completedAt = operationNow();
    queueData.completedAt = completedAt;
    appointmentData.status = "COMPLETED";
    appointmentData.completedAt = completedAt;
  }
  if (status === "SKIPPED") {
    queueData.skippedAt = now;
    appointmentData.status = "NO_SHOW";
  }
  if (status === "CANCELLED") {
    appointmentData.status = "CANCELLED";
    appointmentData.cancelledAt = operationNow();
    appointmentData.cancelledById = userId;
    appointmentData.cancellationReason = cancellationReason;
  }

  try {
    await prisma.$transaction(
      async (transaction) => {
        if (isFinishing) {
          const today = getBusinessDateText(operationNow());
          if (
            dateText(queue.queueSession.queueDate) !== today ||
            dateText(queue.appointment.appointmentDate) !== today
          ) {
            throw new AppError("A consultation can only be finished on its visit date.", 409);
          }
        }
        if (confirmAbsence || ["CALLED", "SERVING"].includes(status)) {
          const today = getBusinessDateText(now);
          const clinicDate = dateText(queue.queueSession.queueDate);
          if (await isClinicDateCancelled(transaction, doctor.id, queue.queueSession.queueDate)) {
            throw new AppError("The clinic day was cancelled.", 409);
          }
          if (isBookedAppointment && clinicDate !== today) {
            throw new AppError("Patients can only be served on their appointment date.", 409);
          }
          const clinicEndTime = clinicDate === today
            ? await resolveClinicEndTime({
                doctorId: doctor.id,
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
            ...(confirmAbsence ? { calledAt: queue.calledAt, serviceStartedAt: null } : {}),
            queueSession: {
              is: {
                status: status === "CALLED" || (isBookedAppointment && status === "SERVING") ? "OPEN" : { not: "CLOSED" },
                ...(isFinishing ? { doctorId: doctor.id, queueDate: queue.queueSession.queueDate } : {}),
              },
            },
            ...(isFinishing ? { appointment: { is: { doctorId: doctor.id, status: "IN_CONSULTATION" } } } : {}),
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
              "Finish the current patient before calling another patient.",
              409,
            );
          }
        }

        if (queue.appointment && Object.keys(appointmentData).length > 0) {
          const appointmentUpdate = await transaction.appointment.updateMany({
            where: {
              id: queue.appointment.id,
              status: queue.appointment.status,
              ...(isFinishing ? { doctorId: doctor.id, queue: { is: { id: queue.id, status: "COMPLETED" } } } : {}),
            },
            data: appointmentData,
          });
          if (!appointmentUpdate.count) {
            throw new AppError("The visit changed. Refresh the queue and try again.", 409);
          }
        }

        if (confirmAbsence) {
          await recordPatientNoShow(transaction, {
            appointmentId: queue.appointmentId, reason: "QUEUE_ABSENCE_CONFIRMED", occurredAt: now, actorUserId: userId,
          });
        } else if (isOnlineSchedule && queue.status === "SKIPPED" && ["CALLED", "CANCELLED"].includes(status)) {
          await excusePatientNoShow(transaction, {
            appointmentId: queue.appointmentId, reason: status === "CALLED" ? "QUEUE_RECALLED" : "QUEUE_CANCELLED", actorUserId: userId,
          });
        }

        if (["CALLED", "SERVING"].includes(status)) {
          await transaction.queueSession.update({
            where: { id: queue.queueSessionId },
            data: {
              currentlyServingNumber: queue.queueNumber,
              ...(status === "CALLED" ? await priorityRotationForCall(transaction, queue) : {}),
            },
          });
        } else if (isFinishing) {
          await transaction.queueSession.updateMany({
            where: { id: queue.queueSessionId, currentlyServingNumber: queue.queueNumber },
            data: { currentlyServingNumber: null },
          });
          await syncCompletedPatientHistory(transaction, queue.patientId, userId);
          await ensureConsultationCharge(transaction, userId, queue.appointmentId);
        } else if (
          ["SKIPPED", "CANCELLED"].includes(status) &&
          queue.queueSession.currentlyServingNumber === queue.queueNumber
        ) {
          await transaction.queueSession.update({
            where: { id: queue.queueSessionId },
            data: { currentlyServingNumber: null },
          });
        }

        const notice = patientQueueStatusNotice(queue, status, doctor.roomNumber);
        await transaction.notification.create({
          data: {
            userId: await patientAccountUserId(queue.patient, transaction),
            appointmentId: queue.appointmentId,
            queueEntryId: queue.id,
            type: "QUEUE_UPDATE",
            channel: "IN_APP",
            status: "SENT",
            ...notice,
            ...(cancellationReason ? { message: `${notice.message} Reason: ${cancellationReason}` } : {}),
            sentAt: operationNow(),
          },
        });

        await writeAuditTrail({
          database: transaction,
          actorUserId: userId,
          action: "QUEUE_STATUS_CHANGED",
          entityType: "QUEUE",
          entityId: queueId,
          newValues: {
            from: queue.status,
            to: status,
            doctorId: doctor.id,
          },
          reason: cancellationReason,
        });
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    if (isSerializationConflict(error) && !operationContext.getStore()?.transaction) {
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

  const updated = await prisma.$transaction(async (transaction) => {
    const saved = await transaction.queueSession.update({
      where: { id: sessionId },
      data: { status },
    });
    await transaction.auditTrail.create({
      data: {
        actorUserId: userId,
        action: "QUEUE_SESSION_STATUS_CHANGED",
        entityType: "QUEUE_SESSION",
        entityId: sessionId,
        newValues: { from: session.status, to: status, doctorId: doctor.id },
      },
    });
    return saved;
  });
  void triggerSmsDispatch();
  return { id: updated.id, status: updated.status };
}

const priorityCategoryLabels = {
  SENIOR_CITIZEN: "senior citizen",
  PERSON_WITH_DISABILITY: "person with disability",
  PREGNANT: "pregnancy",
};

const priorityClaimQueueStatuses = ["WAITING", "CALLED"];

// Review eligibility before consultation: booked appointments need no queue
// entry, while clinic-list priority still applies only to patients in line.
function isPriorityClaimReviewable(request) {
  if (request.status !== "PENDING") return false;
  if (request.appointment) {
    if (dateText(request.appointment.appointmentDate) !== getBusinessDateText() ||
      !["CONFIRMED", "CHECKED_IN", "IN_QUEUE"].includes(request.appointment.status)) return false;
    if (request.appointment.bookingPath === "APPOINTMENT" && !request.queue) {
      return ["CONFIRMED", "CHECKED_IN"].includes(request.appointment.status);
    }
  }
  return (
    Boolean(request.queue) &&
    dateText(request.queue.queueSession.queueDate) === getBusinessDateText() &&
    priorityClaimQueueStatuses.includes(request.queue.status)
  );
}

function serializeSecretaryPriority(request) {
  return {
    id: request.id,
    category: request.category,
    document: priorityDocumentMetadata(request),
    status: request.status,
    canReview: isPriorityClaimReviewable(request),
    requestedAt: request.requestedAt.toISOString(),
    verificationNote: request.verificationNote,
    verifiedAt: request.verifiedAt?.toISOString() ?? null,
    patient: {
      id: request.patient.id,
      name: fullName(request.patient),
      contactNumber: request.patient.contactNumber,
    },
    appointment: request.appointment ? {
      id: request.appointment.id,
      appointmentDate: dateText(request.appointment.appointmentDate),
      startTime: request.appointment.startTime,
      endTime: request.appointment.endTime,
      bookingPath: request.appointment.bookingPath,
      status: request.appointment.status,
    } : null,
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
  if (!priorityClaimQueueStatuses.includes(queue.status)) {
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

export async function listSecretaryPriorityRequests(userId, query = {}) {
  const doctor = await getDoctorForUser(userId);
  const today = toDatabaseDate(getBusinessDateText());
  const requests = await prisma.priorityRequest.findMany({
    where: {
      status: query.status,
      OR: [
        { appointment: { doctorId: doctor.id, appointmentDate: today } },
        { appointmentId: null, queue: { queueSession: { doctorId: doctor.id, queueDate: today } } },
      ],
    },
    include: {
      patient: true,
      appointment: true,
      queue: {
        include: {
          queueSession: { include: { doctor: true } },
        },
      },
    },
    orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
    take: 200,
  });
  return requests.map(serializeSecretaryPriority);
}

export async function getSecretaryPriorityDocument(userId, requestId) {
  const doctor = await getDoctorForUser(userId);
  const request = await prisma.priorityRequest.findFirst({
    where: { id: requestId, OR: [
      { appointment: { doctorId: doctor.id } },
      { queue: { queueSession: { doctorId: doctor.id } } },
    ] },
  });
  if (!request?.documentStoragePath) throw new AppError("Priority ID not found.", 404);
  return { fileName: request.documentFileName, mimeType: request.documentMimeType, body: await readPriorityDocument(request.documentStoragePath) };
}

export async function verifySecretaryPriorityRequest(
  userId,
  requestId,
  input,
) {
  const doctor = await getDoctorForUser(userId);
  const updated = await runSerializableTransaction(prisma, async (transaction) => {
    const existing = await transaction.priorityRequest.findFirst({
      where: { id: requestId, OR: [
        { appointment: { doctorId: doctor.id } },
        { appointmentId: null, queue: { queueSession: { doctorId: doctor.id } } },
      ] },
      include: { patient: true, appointment: true, queue: { include: { queueSession: true } } },
    });
    if (!existing) {
      throw new AppError("Priority request not found.", 404);
    }
    if (existing.status !== "PENDING") {
      throw new AppError("This priority request has already been reviewed.", 409);
    }
    // Match consultation/clinic closure lock order. A simultaneous call or
    // completed review must never leave a second decision or notification.
    if (existing.queueEntryId) await transaction.$queryRaw`
      SELECT "id" FROM "QueueEntry" WHERE "id" = ${existing.queueEntryId}::uuid FOR UPDATE
    `;
    if (existing.appointmentId) await transaction.$queryRaw`
      SELECT "id" FROM "Appointment" WHERE "id" = ${existing.appointmentId}::uuid FOR UPDATE
    `;
    if (!isPriorityClaimReviewable(existing)) {
      throw new AppError(
        "This priority request can only be reviewed before consultation on the visit date.",
        409,
      );
    }

    const isApproved = input.status === "APPROVED";
    const categoryLabel = priorityCategoryLabels[existing.category];
    const note = input.verificationNote?.trim() || null;
    const title = isApproved ? "Priority approved" : "Priority not approved";
    const message = isApproved
      ? `Your ${categoryLabel} priority was verified for this visit.`
      : `Your ${categoryLabel} priority could not be verified${note ? `: ${note}` : "."}`;

    const decision = await transaction.priorityRequest.updateMany({
      where: { id: requestId, status: "PENDING" },
      data: {
        status: input.status,
        verificationNote: note,
        verifiedById: userId,
        verifiedAt: operationNow(),
      },
    });
    if (decision.count !== 1) throw new AppError("This priority request has already been reviewed.", 409);
    if (isApproved) {
      await saveApprovedPriorityPlacement(transaction, existing.queue ? { ...existing.queue, appointment: existing.appointment } : null);
    }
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
        userId: await patientAccountUserId(existing.patient, transaction),
        appointmentId: existing.appointmentId,
        queueEntryId: existing.queueEntryId,
        type: "QUEUE_UPDATE",
        channel: "IN_APP",
        status: "SENT",
        title,
        message,
        sentAt: operationNow(),
      },
    });
    return transaction.priorityRequest.findUniqueOrThrow({ where: { id: requestId } });
  });
  void triggerSmsDispatch();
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
  const isAppointment = queueLaneOf(queue.appointment) === "APPOINTMENT";
  const destination = doctor.roomNumber ? `room ${doctor.roomNumber}` : "the clinic";
  const { title, message } = isAppointment
    ? isNearNotice
      ? { title: "Your turn is near", message: `Your appointment is approaching. Please be ready near ${destination}.` }
      : patientQueueStatusNotice(queue, "CALLED", doctor.roomNumber)
    : {
        title: isNearNotice ? "Your turn is near" : "It is your turn",
        message: isNearNotice
          ? `Queue number ${queue.queueNumber} is third in line. Please be ready near the clinic.`
          : `Queue number ${queue.queueNumber} is being called. Please proceed to the clinic.`,
      };

  const smsStatus = await prisma.$transaction(async (transaction) => {
    if (
      isNearNotice &&
      !(await isQueueThirdInLine(
        transaction,
        queue.queueSessionId,
        queue.id,
      ))
    ) {
      throw new AppError(
        "Only the waiting patient currently third in line can receive a near-turn notice.",
        409,
      );
    }

    let nearSmsStatus = null;
    if (isNearNotice) {
      const enqueued = await enqueueThirdInLineSms(
        transaction,
        queue.queueSessionId,
      );
      if (enqueued === 0) {
        throw new AppError(
          "The third-in-line alert was already requested for this queue entry.",
          409,
        );
      }
      const sms = await transaction.notification.findUniqueOrThrow({
        where: { deduplicationKey: `sms:queue-near:${queue.id}` },
        select: { status: true },
      });
      nearSmsStatus = sms.status;
    }

    await transaction.notification.create({
      data: {
        userId: await patientAccountUserId(queue.patient, transaction),
        appointmentId: queue.appointmentId,
        queueEntryId: queue.id,
        type: "QUEUE_UPDATE",
        channel: "IN_APP",
        status: "SENT",
        title,
        message,
        sentAt: operationNow(),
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

    return nearSmsStatus;
  });
  if (isNearNotice && smsStatus === "PENDING") {
    void triggerSmsDispatch();
  }

  return {
    id: queue.id,
    queueNumber: queue.queueNumber,
    status: queue.status,
    noticeType,
    smsStatus,
  };
}

function doctorPatientInclude(appointmentScope) {
  return {
    user: true,
    appointments: {
      where: appointmentScope,
      include: { queue: true },
      orderBy: [{ appointmentDate: "desc" }, { startTime: "desc" }, { id: "desc" }],
      take: 1,
    },
    _count: { select: { appointments: { where: appointmentScope } } },
  };
}

export async function getDoctorAppointmentPatient(userId, appointmentId) {
  const doctor = await getDoctorForUser(userId);
  const appointmentScope = { doctorId: doctor.id };
  const patient = await prisma.patient.findFirst({
    where: canonicalPatientDirectoryWhere(
      matchingPatientRecordWhere({ appointments: { some: { id: appointmentId, ...appointmentScope } } }),
    ),
    include: doctorPatientInclude(appointmentScope),
  });
  if (!patient) throw new AppError("Appointment not found.", 404);

  const { patients: [record], recordIds } = await loadPatientDirectoryRecords([patient], { appointmentScope });
  const completedAppointments = await prisma.appointment.findMany({
    where: { ...appointmentScope, patientId: { in: recordIds }, status: "COMPLETED" },
    include: { queue: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return serializeDoctorPatient(record, completedAppointments);
}

export async function listDoctorPatients(userId, query) {
  const doctor = await getDoctorForUser(userId);
  const search = query.search?.trim() ?? "";
  const completedOnly = query.records === "COMPLETED";
  const archivedView = query.view === "ARCHIVED";
  const archivedIds = await listArchivedPatientIds();

  /* Nothing archived means the default list needs no condition at all, and
     the archived list is empty without a second query. */
  if (archivedView && archivedIds.length === 0) {
    if (query.cursor) {
      throw new AppError("Patient page cursor is invalid. Start at the first page.", 400);
    }
    return query.pageSize
      ? { patients: [], pageInfo: { nextCursor: null } }
      : [];
  }

  const archiveScope = archivedView
    ? { id: { in: archivedIds } }
    : archivedIds.length
      ? { id: { notIn: archivedIds } }
      : {};
  const archiveDetails = archivedView
    ? await listArchivedPatients()
    : null;
  const appointmentScope = {
    doctorId: doctor.id,
    ...(completedOnly ? { status: "COMPLETED" } : {}),
  };
  const patientQuery = {
    where: canonicalPatientDirectoryWhere(
      matchingPatientRecordWhere({ appointments: { some: appointmentScope } }),
      archiveScope,
      matchingPatientRecordWhere(buildPatientSearchWhere(search, { includeEmail: true })),
    ),
    include: doctorPatientInclude(appointmentScope),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: search ? 50 : 200,
  };
  const page = query.pageSize
    ? await findPatientDirectoryPage(prisma, {
        where: patientQuery.where,
        include: patientQuery.include,
        pageSize: query.pageSize,
        cursor: query.cursor,
      })
    : null;
  const { patients, canonicalByRecordId, recordIds } = await loadPatientDirectoryRecords(
    page?.patients ?? await prisma.patient.findMany(patientQuery),
    { appointmentScope, appointmentInclude: { queue: true } },
  );

  const completedAppointments = patients.length
    ? await prisma.appointment.findMany({
        where: {
          doctorId: doctor.id,
          patientId: { in: recordIds },
          status: "COMPLETED",
        },
        include: { queue: true },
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

  const results = patients.map((patient) => ({
    ...serializeDoctorPatient(patient, completedByPatient.get(patient.id) ?? []),
    linkedPatientIds: patient.linkedPatientIds,
    linkedPatientIdentities: patient.linkedPatientIdentities,
    ...(archiveDetails ? { archive: archiveDetails.get(patient.id) ?? null } : {}),
  }));
  return page
    ? { patients: results, pageInfo: { nextCursor: page.nextCursor } }
    : results;
}

export async function cancelDoctorAppointment(
  userId,
  appointmentId,
  reason,
) {
  const doctor = await getDoctorForUser(userId);
  const cancellationReason = cancellationReasonSchema.parse(reason);
  const cancelledAt = operationNow();
  let updated;
  try {
    updated = await runSerializableTransaction(prisma, async (transaction) => {
      const appointment = await transaction.appointment.findFirst({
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

      const transition = await transaction.appointment.updateMany({
        where: {
          id: appointment.id,
          doctorId: doctor.id,
          status: appointment.status,
        },
        data: {
          status: "CANCELLED",
          cancellationReason,
          cancelledById: userId,
          cancelledAt,
        },
      });
      if (transition.count !== 1) {
        throw new AppError(
          "This appointment changed while it was being cancelled. Refresh the appointment list.",
          409,
        );
      }

      await cancelActiveQueueEntry(transaction, appointment.queue);

      await transaction.notification.create({
        data: {
          userId: await patientAccountUserId(appointment.patient, transaction),
          appointmentId: appointment.id,
          queueEntryId: appointment.queue?.id ?? null,
          type: "DOCTOR_CANCELLATION",
          channel: "IN_APP",
          status: "SENT",
          title: "Appointment cancelled by doctor",
          message: `Your appointment on ${appointmentWhen(appointment)} was cancelled by your doctor. Reason: ${cancellationReason}`,
          sentAt: cancelledAt,
        },
      });

      await enqueueDoctorCancellationSms(transaction, {
        appointment,
        appointmentWhen: appointmentWhen(appointment),
        cancellationReason,
      });
      await writeAuditTrail({ database: transaction, actorUserId: userId, action: "APPOINTMENT_CANCELLED", entityType: "APPOINTMENT", entityId: appointment.id,
        oldValues: { status: appointment.status }, newValues: { status: "CANCELLED" }, reason: cancellationReason });
      return transaction.appointment.findUniqueOrThrow({
        where: { id: appointment.id },
        include: {
          patient: { include: { user: true } },
          queue: true,
        },
      });
    });
  } catch (error) {
    if (error.code === "P2034") {
      throw new AppError(
        "This appointment changed while it was being cancelled. Refresh the appointment list.",
        409,
      );
    }
    throw error;
  }
  void triggerSmsDispatch();
  return serializeDoctorAppointment(updated);
}

function requireSecretary(actor, message) {
  if (actor?.role.code !== "DOCTOR_SECRETARY") {
    throw new AppError(message, 403);
  }
}

/* Long enough to collapse one lookup episode, short enough that a genuine
   second lookup a minute and a half later still earns its own row. */
const WALK_IN_SEARCH_AUDIT_WINDOW_MS = 60_000;

export async function registerSecretaryWalkIn(userId, input) {
  const actor = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: { select: { code: true } } },
  });
  requireSecretary(
    actor,
    "Only the Secretary can register walk-in visits.",
  );

  if (!input.existingPatientId || input.newPatient) {
    throw new AppError(
      "OPD Staff must register first-time patients. Select an existing patient record.",
      403,
    );
  }

  // The ONLY source of doctorId. It is never read from `input`, and the schema
  // does not declare it, so a posted doctorId is stripped before it gets here.
  const doctor = await getDoctorForUser(userId);

  return registerWalkInVisit({
    actorUserId: userId,
    doctorId: doctor.id,
    auditAction: "WALK_IN_REGISTERED_BY_SECRETARY",
    input,
    verifyPriorityInPerson: true,
  });
}

/* Deliberately narrower than the OPD staff directory. Name, birth date and a
   masked contact number are what it takes to identify someone standing at a
   counter; address, email, hospital number and the whole visit history with
   its diagnoses are omitted, because this query reaches outside the
   secretary's assigned-doctor scope. */
export async function searchWalkInPatients(userId, query) {
  const actor = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: { select: { code: true } } },
  });
  requireSecretary(
    actor,
    "Only the Secretary can search patients for walk-in registration.",
  );

  const doctor = await getDoctorForUser(userId);
  const { search } = query;

  /* Token-by-token matching lives in buildPatientSearchWhere, shared with the
     OPD staff directory so the two cannot drift. includeEmail stays off here:
     this result deliberately carries no email address. */
  const patients = await prisma.patient.findMany({
    where: canonicalPatientDirectoryWhere(
      { user: { role: { code: "PATIENT" } } },
      matchingPatientRecordWhere(buildPatientSearchWhere(search)),
    ),
    select: {
      id: true,
      firstName: true,
      middleName: true,
      lastName: true,
      suffix: true,
      contactNumber: true,
      dateOfBirth: true,
      user: {
        select: {
          verifiedPatientRecords: {
            where: { patient: { appointments: { some: { doctorId: doctor.id } } } },
            select: { patientId: true },
            take: 1,
          },
        },
      },
      appointments: {
        where: { doctorId: doctor.id },
        select: { id: true },
        take: 1,
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 10,
  });

  /* The result count is audited rather than the search term: accountability
     without writing patient-identifying strings into the audit log.

     Deduped so live-as-you-type produces one row per real lookup instead of
     one per settled keystroke. Two terms count as the same lookup when they
     normalise to the same token list -- that is, when they produce the same
     query -- so "juan  dela cruz" and "Juan Dela Cruz" are one.

     Fire-and-forget: this is accountability, not part of the response, and it
     should never add latency to a keystroke. */
  if (
    shouldWriteRepeatedAudit({
      actorUserId: userId,
      action: "WALK_IN_PATIENT_SEARCHED",
      fingerprint: fingerprintAuditValue(
        patientSearchTokens(search).join(" ").toLowerCase(),
      ),
      windowMs: WALK_IN_SEARCH_AUDIT_WINDOW_MS,
    })
  ) {
    void writeAuditTrail({
      actorUserId: userId,
      action: "WALK_IN_PATIENT_SEARCHED",
      entityType: "PATIENT",
      newValues: { resultCount: patients.length },
    }).catch((auditError) => {
      console.error("Failed to record walk-in patient search", auditError);
    });
  }

  return patients.map((patient) => ({
    id: patient.id,
    name: [
      patient.firstName,
      patient.middleName,
      patient.lastName,
      patient.suffix,
    ]
      .filter(Boolean)
      .join(" "),
    dateOfBirth: patient.dateOfBirth,
    contactNumberSuffix: (patient.contactNumber ?? "").slice(-4),
    seenByYourDoctor: patient.appointments.length > 0 || patient.user.verifiedPatientRecords.length > 0,
  }));
}
