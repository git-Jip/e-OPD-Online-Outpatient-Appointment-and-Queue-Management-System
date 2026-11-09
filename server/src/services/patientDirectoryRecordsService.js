import { prisma } from "../config/prisma.js";
import { accessiblePatientIds } from "./patientRecordAccessService.js";
import { completedHospitalHistory, latestCompletedPatientVisits } from "./patientHospitalHistoryService.js";

// Only a completed, verified connection joins directory records. Matching names
// and pending connection requests must never combine patients or expose history.
export function canonicalPatientDirectoryWhere(...scopes) {
  return {
    AND: [
      { NOT: { verifiedAccountAccess: { is: { user: { patient: { isNot: null } } } } } },
      ...scopes,
    ],
  };
}

export function matchingPatientRecordWhere(where) {
  if (!where || Object.keys(where).length === 0) return {};
  return {
    OR: [
      where,
      { user: { verifiedPatientRecords: { some: { patient: where } } } },
    ],
  };
}

export async function canonicalPatientId(patientId, database = prisma) {
  const patient = await database.patient.findUnique({
    where: { id: patientId },
    select: {
      id: true,
      verifiedAccountAccess: { select: { user: { select: { patient: { select: { id: true } } } } } },
    },
  });
  return patient?.verifiedAccountAccess?.user?.patient?.id ?? patient?.id ?? null;
}

export async function patientRecordIds(patientId, database = prisma) {
  const id = await canonicalPatientId(patientId, database);
  if (!id) return [];
  const patient = await database.patient.findUnique({ where: { id }, select: { userId: true } });
  return accessiblePatientIds(patient.userId, database);
}

function newestAppointment(first, second) {
  if (!first) return second;
  if (!second) return first;
  const dateDifference = new Date(first.appointmentDate) - new Date(second.appointmentDate);
  if (dateDifference) return dateDifference > 0 ? first : second;
  const timeDifference = (first.startTime ?? "").localeCompare(second.startTime ?? "");
  if (timeDifference) return timeDifference > 0 ? first : second;
  return first.id > second.id ? first : second;
}

// Keep the original clinical IDs intact (including offline replay evidence),
// while presenting one account and its verified records before serialization.
export async function loadPatientDirectoryRecords(patients, {
  appointmentScope = {},
  appointmentInclude = { queue: true },
  database = prisma,
} = {}) {
  const canonicalByRecordId = new Map(patients.map((patient) => [patient.id, patient.id]));
  if (!patients.length) return { patients, canonicalByRecordId, recordIds: [] };

  const canonicalByUserId = new Map(patients.map((patient) => [patient.userId, patient.id]));
  const access = await database.patientRecordAccess.findMany({
    where: { userId: { in: [...canonicalByUserId.keys()] } },
    select: { userId: true, patientId: true },
  });
  for (const record of access) canonicalByRecordId.set(record.patientId, canonicalByUserId.get(record.userId));
  const linkedIds = access.map((record) => record.patientId);
  const linkedPatients = linkedIds.length ? await database.patient.findMany({
    where: { id: { in: linkedIds } },
    include: {
      appointments: {
        where: appointmentScope,
        include: appointmentInclude,
        orderBy: [{ appointmentDate: "desc" }, { startTime: "desc" }, { id: "desc" }],
        take: 1,
      },
      _count: { select: { appointments: { where: appointmentScope } } },
    },
  }) : [];

  const combined = new Map(patients.map((patient) => [patient.id, {
    ...patient,
    appointments: [...(patient.appointments ?? [])],
    _count: { ...patient._count },
    linkedPatientIds: [patient.id],
    linkedPatientIdentities: [directoryIdentity(patient)],
  }]));
  for (const record of linkedPatients) {
    const patient = combined.get(canonicalByRecordId.get(record.id));
    patient.linkedPatientIds.push(record.id);
    patient.linkedPatientIdentities.push(directoryIdentity(record));
    patient._count.appointments = (patient._count.appointments ?? 0) + record._count.appointments;
    const latest = newestAppointment(patient.appointments[0], record.appointments[0]);
    patient.appointments = latest ? [latest] : [];
    // Hospital identifiers belong to the existing record, whereas current
    // personal/contact details come from the patient's own account.
    for (const field of ["hospitalPatientNumber", "lastHospitalVisitDate", "previousHospitalDoctor"]) {
      if (!patient[field] && record[field]) patient[field] = record[field];
    }
  }
  // Project existing records from completed visits too, so directories remain
  // accurate while the data backfill is being rolled out.
  const completed = await latestCompletedPatientVisits([...canonicalByRecordId.keys()], database);
  const updatedPatients = new Set();
  for (const visit of completed) {
    const patientId = canonicalByRecordId.get(visit.patientId);
    if (updatedPatients.has(patientId)) continue;
    Object.assign(combined.get(patientId), completedHospitalHistory(visit));
    updatedPatients.add(patientId);
  }
  return {
    patients: patients.map((patient) => combined.get(patient.id)),
    canonicalByRecordId,
    recordIds: [...canonicalByRecordId.keys()],
  };
}

function directoryIdentity(patient) {
  return {
    id: patient.id,
    firstName: patient.firstName,
    middleName: patient.middleName,
    lastName: patient.lastName,
    suffix: patient.suffix,
    contactNumber: patient.contactNumber,
    contactNumberNormalized: patient.contactNumberNormalized,
  };
}
