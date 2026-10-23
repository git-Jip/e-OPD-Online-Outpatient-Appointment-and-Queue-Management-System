import { protectClinicService } from "../clinic-outage/writerContext.js";
import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { prisma } from "../config/prisma.js";
import { lockUserForUpdate } from "../common/utils/transaction.js";
import { writeAuditTrail } from "./auditService.js";
import { toDatabaseDate } from "./doctorService.js";

/* Archiving hides a patient from the directories. It changes nothing else.
 *
 * The state lives in the generic Archive table rather than on Patient, so no
 * migration is needed and a revert leaves inert rows behind instead of a dead
 * column. Archive has no Prisma relation to Patient -- it is keyed by strings --
 * so the directories cannot join it and ask for the ids instead. */
const ENTITY_TYPE = "PATIENT";

/* A visit the front desk is still working on. Archiving one of these would take
   the patient off the screen of the person who has to act on them next. */
const activeVisitStatuses = ["CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"];

function fullName(patient) {
  return [patient.firstName, patient.middleName, patient.lastName, patient.suffix]
    .filter(Boolean)
    .join(" ");
}

/* Read by the administrator Archives page, which lists every entity type and
   has no Patient row to join against -- only the Archive row.

   This was written before anything read it: listArchives() filtered to USER,
   so no patient archive ever reached that page, and the original reason given
   (that the archived list would otherwise need a patient join) was false --
   the directory's archived view returns reason, date and actor only. Dropping
   that filter is what made this snapshot load-bearing. */
function archiveSnapshot(patient) {
  return {
    name: fullName(patient),
    contactNumber: patient.contactNumber,
    dateOfBirth: patient.dateOfBirth?.toISOString().slice(0, 10) ?? null,
  };
}

export async function listArchivedPatientIds(database = prisma) {
  const archives = await database.archive.findMany({
    where: { entityType: ENTITY_TYPE, restoredAt: null },
    select: { entityId: true },
  });

  return archives.map((archive) => archive.entityId);
}

/* A User carries no name of its own; it lives on whichever role profile the
   account has. Only the two roles that may archive are included, because only
   they can appear here. */
const archivedByInclude = {
  archivedBy: {
    include: { role: true, doctorSecretary: true, opdStaff: true },
  },
};

function archivedByName(user) {
  if (!user) {
    return null;
  }

  const profile =
    user.role?.code === "OPD_STAFF" ? user.opdStaff : user.doctorSecretary;

  return profile ? fullName(profile) : user.email;
}

export async function listArchivedPatients(database = prisma) {
  const archives = await database.archive.findMany({
    where: { entityType: ENTITY_TYPE, restoredAt: null },
    include: archivedByInclude,
  });

  return new Map(
    archives.map((archive) => [
      archive.entityId,
      {
        reason: archive.reason,
        archivedAt: archive.archivedAt.toISOString(),
        archivedByName: archivedByName(archive.archivedBy),
      },
    ]),
  );
}

async function findActiveArchive(database, patientId) {
  return database.archive.findFirst({
    where: { entityType: ENTITY_TYPE, entityId: patientId, restoredAt: null },
  });
}

async function requireSecretaryPatientScope(transaction, actorUserId, patientId) {
  const secretary = await transaction.doctorSecretary.findUnique({
    where: { userId: actorUserId },
    select: { assignedDoctorId: true, isActive: true },
  });
  const completedVisit = secretary?.isActive
    ? await transaction.appointment.findFirst({
        where: {
          patientId,
          doctorId: secretary.assignedDoctorId,
          status: "COMPLETED",
        },
        select: { id: true },
      })
    : null;
  if (!completedVisit) {
    throw new AppError("Patient record not found.", 404);
  }
}

async function lockPatient(transaction, patientId) {
  const patient = await transaction.patient.findUnique({
    where: { id: patientId },
  });
  if (!patient) {
    throw new AppError("Patient record not found.", 404);
  }
  await lockUserForUpdate(transaction, patient.userId);
  return patient;
}

async function archivePatientClinicImplementation(
  actor,
  patientId,
  reason,
  { assignedDoctorScope = false } = {},
) {
  const result = await prisma.$transaction(async (transaction) => {
    const patient = await lockPatient(transaction, patientId);

    /* A physical row-version change makes an older SERIALIZABLE check-in
       snapshot retry after taking this shared lock. The account values stay
       unchanged, including updatedAt. READ COMMITTED guard reads below see
       any activity that committed before this lock was acquired. */
    await transaction.$executeRaw`
      UPDATE "User" SET "id" = "id" WHERE "id" = ${patient.userId}::uuid
    `;

    if (assignedDoctorScope) {
      await requireSecretaryPatientScope(
        transaction,
        actor.actorUserId,
        patientId,
      );
    }

    if (await findActiveArchive(transaction, patientId)) {
      throw new AppError("This patient is already archived.", 409);
    }

    const activeVisit = await transaction.appointment.findFirst({
      where: {
        patientId,
        appointmentDate: toDatabaseDate(getBusinessDateText()),
        status: { in: activeVisitStatuses },
      },
      orderBy: { startTime: "asc" },
    });
    if (activeVisit) {
      throw new AppError(
        "This patient has a visit in progress today. Finish or cancel it before archiving.",
        409,
        {
          code: "PATIENT_ARCHIVE_ACTIVE_VISIT",
          status: activeVisit.status,
          appointmentDate: activeVisit.appointmentDate
            .toISOString()
            .slice(0, 10),
        },
      );
    }

    const unpaidBill = await transaction.paymentRecord.findFirst({
      where: {
        isPosted: true,
        status: "UNPAID",
        OR: [
          { appointment: { patientId } },
          { medicalRequest: { patientId } },
        ],
      },
      orderBy: { createdAt: "asc" },
    });
    if (unpaidBill) {
      throw new AppError(
        "This patient has an unpaid bill. Settle or cancel it before archiving.",
        409,
        {
          code: "PATIENT_ARCHIVE_UNPAID_BILL",
          amountDue: Number(unpaidBill.amountDue),
        },
      );
    }

    const archive = await transaction.archive.upsert({
      where: {
        entityType_entityId: { entityType: ENTITY_TYPE, entityId: patientId },
      },
      update: {
        snapshot: archiveSnapshot(patient),
        reason,
        archivedById: actor.actorUserId,
        archivedAt: new Date(),
        restoredById: null,
        restoredAt: null,
      },
      create: {
        entityType: ENTITY_TYPE,
        entityId: patientId,
        snapshot: archiveSnapshot(patient),
        reason,
        archivedById: actor.actorUserId,
      },
    });

    await writeAuditTrail({
      ...actor,
      database: transaction,
      action: "PATIENT_ARCHIVED",
      entityType: ENTITY_TYPE,
      entityId: patientId,
      newValues: { reason },
    });
    return archive;
  }, { isolationLevel: "ReadCommitted" });

  return { id: result.id, archivedAt: result.archivedAt.toISOString() };
}

/* `missingIsError` is false for the automatic restore a return visit triggers:
   almost every booking is for a patient who was never archived, and that is not
   a failure. The manual endpoint keeps its 404. */
async function restorePatientClinicImplementation(
  actor,
  patientId,
  {
    automatic = false,
    database = prisma,
    missingIsError = true,
    assignedDoctorScope = false,
  } = {},
) {
  const restore = async (transaction) => {
    await lockPatient(transaction, patientId);
    if (assignedDoctorScope) {
      await requireSecretaryPatientScope(
        transaction,
        actor.actorUserId,
        patientId,
      );
    }
    const archive = await findActiveArchive(transaction, patientId);

    if (!archive) {
      if (missingIsError) {
        throw new AppError("This patient is not archived.", 404);
      }
      return { restored: false };
    }

    await transaction.archive.update({
      where: { id: archive.id },
      data: { restoredById: actor.actorUserId, restoredAt: new Date() },
    });

    await writeAuditTrail({
      ...actor,
      database: transaction,
      action: "PATIENT_RESTORED",
      entityType: ENTITY_TYPE,
      entityId: patientId,
      oldValues: { reason: archive.reason },
      newValues: { automatic },
    });

    return { restored: true };
  };

  return database === prisma ? prisma.$transaction(restore) : restore(database);
}

export const archivePatient = protectClinicService(archivePatientClinicImplementation, "patient:1");

export const restorePatient = protectClinicService(restorePatientClinicImplementation, "patient:1");
