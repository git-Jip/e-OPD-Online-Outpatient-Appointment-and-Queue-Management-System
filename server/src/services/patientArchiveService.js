import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { prisma } from "../config/prisma.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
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

export async function archivePatient(actor, patientId, reason) {
  /* Serializable, not merely transactional.
   *
     An earlier version wrapped these guards in a plain `prisma.$transaction`
     and claimed that closed the race. It did not: that runs at READ
     COMMITTED, where each statement takes a fresh snapshot and a plain SELECT
     takes no lock, so a check-in or a posted bill committing between a guard
     read and the upsert still got through. Isolation is what closes the
     window -- the conflicting pair now fails and replays from a fresh
     snapshot, and the helper retries P2034 for us.

     Safe to raise here because archivePatient owns this transaction and
     shares it with nothing; booking and walk-in registration are untouched. */
  const result = await runSerializableTransaction(prisma, async (transaction) => {
    const patient = await transaction.patient.findUnique({
      where: { id: patientId },
    });
    if (!patient) {
      throw new AppError("Patient record not found.", 404);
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

    return transaction.archive.upsert({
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
  });

  await writeAuditTrail({
    ...actor,
    action: "PATIENT_ARCHIVED",
    entityType: ENTITY_TYPE,
    entityId: patientId,
    newValues: { reason },
  });

  return { id: result.id, archivedAt: result.archivedAt.toISOString() };
}

/* `missingIsError` is false for the automatic restore a return visit triggers:
   almost every booking is for a patient who was never archived, and that is not
   a failure. The manual endpoint keeps its 404. */
export async function restorePatient(
  actor,
  patientId,
  { automatic = false, database = prisma, missingIsError = true } = {},
) {
  const archive = await findActiveArchive(database, patientId);

  if (!archive) {
    if (missingIsError) {
      throw new AppError("This patient is not archived.", 404);
    }

    return { restored: false };
  }

  await database.archive.update({
    where: { id: archive.id },
    data: { restoredById: actor.actorUserId, restoredAt: new Date() },
  });

  await writeAuditTrail({
    ...actor,
    database,
    action: "PATIENT_RESTORED",
    entityType: ENTITY_TYPE,
    entityId: patientId,
    oldValues: { reason: archive.reason },
    newValues: { automatic },
  });

  return { restored: true };
}
