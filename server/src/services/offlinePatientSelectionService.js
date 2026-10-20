import { z } from "zod";
import { buildPatientSearchWhere } from "../common/utils/patientSearch.js";
import { authorizeOfflinePersonnel, offlineAudit, offlineFailure } from "./offlinePersonnelService.js";

const searchSchema = z.object({
  search: z.string().trim().min(2).max(100),
}).strict();
const batchSize = 50;
const scanBudget = 500;
const resultLimit = 10;

// This lookup supports the limited-selection fallback when the active patient
// directory exceeds the offline snapshot budget. Archived records can be
// restored online, but cannot enter an offline snapshot. Keep search results
// bounded even though automatic preparation has its own capped projection.
export async function searchOfflinePatientCandidates(database, auth, query, now = new Date()) {
  const { search } = searchSchema.parse(query);
  return database.$transaction(async (tx) => {
    const context = await authorizeOfflinePersonnel(tx, auth, now);
    if (context.role !== "DOCTOR_SECRETARY") {
      offlineFailure("OFFLINE_ROLE_NOT_ALLOWED", "Only a doctor secretary can select existing patients for offline walk-ins.");
    }
    const where = {
      user: { status: "ACTIVE", deletedAt: null, role: { code: "PATIENT", isActive: true } },
      ...buildPatientSearchWhere(search),
    };
    const orderBy = [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }];
    const results = [];
    let cursor;
    let scanned = 0;
    while (scanned < scanBudget && results.length < resultLimit) {
      const take = Math.min(batchSize, scanBudget - scanned);
      const patients = await tx.patient.findMany({
        where, orderBy, take,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        select: {
          id: true, firstName: true, middleName: true, lastName: true, suffix: true,
          dateOfBirth: true, contactNumber: true,
          appointments: { where: { doctorId: context.doctorId }, select: { id: true }, take: 1 },
        },
      });
      if (!patients.length) break;
      scanned += patients.length;
      cursor = patients.at(-1).id;
      const archives = await tx.archive.findMany({
        where: { entityType: "PATIENT", restoredAt: null, entityId: { in: patients.map((patient) => patient.id) } },
        select: { entityId: true },
      });
      const archivedIds = new Set(archives.map((row) => row.entityId));
      for (const patient of patients) {
        if (archivedIds.has(patient.id)) continue;
        results.push({
          id: patient.id,
          name: [patient.firstName, patient.middleName, patient.lastName, patient.suffix].filter(Boolean).join(" "),
          dateOfBirth: patient.dateOfBirth,
          contactNumberSuffix: patient.contactNumber.slice(-4),
          seenByYourDoctor: patient.appointments.length > 0,
        });
        if (results.length === resultLimit) break;
      }
      if (patients.length < take) break;
    }
    if (scanned === scanBudget && results.length < resultLimit) {
      const more = await tx.patient.findFirst({ where, orderBy, cursor: { id: cursor }, skip: 1,
        select: { id: true } });
      if (more) offlineFailure("OFFLINE_PATIENT_SEARCH_TOO_BROAD",
        "Use a more specific patient name or contact number to prepare offline work.", 422);
    }
    await offlineAudit(tx, auth, "OFFLINE_PATIENT_CANDIDATES_SEARCHED", "DOCTOR", context.doctorId,
      { resultCount: results.length });
    return results;
  }, { isolationLevel: "RepeatableRead" });
}
