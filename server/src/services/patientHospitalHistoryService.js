import { prisma } from "../config/prisma.js";
import { auditRecordChange } from "./auditService.js";

const completedVisitOrder = [
  { appointmentDate: "desc" }, { startTime: "desc" }, { id: "desc" },
];
const completedVisitSelect = {
  id: true, patientId: true, appointmentDate: true, startTime: true,
  doctor: { select: { firstName: true, middleName: true, lastName: true, suffix: true } },
};

export function completedHospitalHistory(visit) {
  return {
    isExistingHospitalPatient: true,
    lastHospitalVisitDate: visit.appointmentDate,
    previousHospitalDoctor: [
      visit.doctor.firstName, visit.doctor.middleName, visit.doctor.lastName, visit.doctor.suffix,
    ].map(part => part?.trim()).filter(Boolean).join(" "),
  };
}

// Only a verified counter connection can contribute another record's history.
export async function getPatientHospitalHistory(patientId, database = prisma) {
  const visit = await database.appointment.findFirst({
    where: {
      status: "COMPLETED",
      OR: [
        { patientId },
        { patient: { verifiedAccountAccess: { is: { user: { patient: { is: { id: patientId } } } } } } },
      ],
    },
    select: completedVisitSelect,
    orderBy: completedVisitOrder,
  });
  return visit ? completedHospitalHistory(visit) : null;
}

export async function latestCompletedPatientVisits(patientIds, database = prisma) {
  if (!patientIds.length) return [];
  return database.appointment.findMany({
    where: { patientId: { in: patientIds }, status: "COMPLETED" },
    select: completedVisitSelect,
    orderBy: completedVisitOrder,
    distinct: ["patientId"],
  });
}

// Call inside the transaction that finishes the consultation. Billing, queue,
// patient classification and hospital history then commit or roll back together.
export async function syncCompletedPatientHistory(database, patientId, actorUserId) {
  const history = await getPatientHospitalHistory(patientId, database);
  if (!history) return;
  const before = await database.patient.findUnique({ where: { id: patientId }, select: { isExistingHospitalPatient: true, lastHospitalVisitDate: true, previousHospitalDoctor: true } });
  await database.patient.update({ where: { id: patientId }, data: history });
  await auditRecordChange({ database, actorUserId, action: "PATIENT_HOSPITAL_HISTORY_UPDATED", entityType: "PATIENT", entityId: patientId,
    before, after: history, fields: Object.keys(history) });

  const access = await database.patientRecordAccess.findUnique({
    where: { patientId },
    select: { user: { select: { patient: { select: { id: true } } } } },
  });
  const currentPatientId = access?.user?.patient?.id;
  if (currentPatientId && currentPatientId !== patientId) {
    const currentHistory = await getPatientHospitalHistory(currentPatientId, database);
    if (currentHistory) {
      const currentBefore = await database.patient.findUnique({ where: { id: currentPatientId }, select: { isExistingHospitalPatient: true, lastHospitalVisitDate: true, previousHospitalDoctor: true } });
      await database.patient.update({ where: { id: currentPatientId }, data: currentHistory });
      await auditRecordChange({ database, actorUserId, action: "PATIENT_HOSPITAL_HISTORY_UPDATED", entityType: "PATIENT", entityId: currentPatientId,
        before: currentBefore, after: currentHistory, fields: Object.keys(currentHistory) });
    }
  }
}
