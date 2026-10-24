import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { normalizeDoctorSpecialization } from "../common/utils/doctorSpecialization.js";

const configKey = "doctor_specializations";
const defaults = ["INTERNAL MEDICINE", "SURGEON", "OB-GYNECOLOGIST", "PEDIATRICIAN", "ENT"];
const canonicalName = (value) => normalizeDoctorSpecialization(value.trim().replace(/\s+/g, " ")).toUpperCase();

export const specializationNameSchema = z.string().trim().min(2).max(150).transform(canonicalName);

export async function listDoctorSpecializations(database = prisma) {
  const config = await database.systemConfig.findUnique({ where: { key: configKey } });
  if (!config) return [...defaults];
  if (!Array.isArray(config.value) || config.value.some((name) => typeof name !== "string")) {
    throw new AppError("The specialization list could not be loaded.", 503);
  }
  return [...config.value].sort((left, right) => left.localeCompare(right));
}

async function lockCatalog(transaction) {
  await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('e-opd:doctor-specializations'))::text`;
}

// Called inside the profile write transaction so removal and assignment cannot race.
export async function resolveDoctorSpecialization(value, currentValue, transaction) {
  if (value === currentValue) return currentValue;
  await lockCatalog(transaction);
  const selected = (await listDoctorSpecializations(transaction))
    .find((name) => name === canonicalName(value));
  if (!selected) {
    throw new AppError("Choose an available specialization. Refresh the list if it has changed.", 400);
  }
  return selected;
}

export async function changeDoctorSpecialization(actor, value, operation, database = prisma) {
  const name = specializationNameSchema.parse(value);
  if (!["add", "remove"].includes(operation)) throw new TypeError("Invalid specialization action.");
  return database.$transaction(async (transaction) => {
    await lockCatalog(transaction);
    const previous = await listDoctorSpecializations(transaction);
    const exists = previous.includes(name);
    if (operation === "add" && exists) throw new AppError("This specialization already exists.", 409);
    if (operation === "remove" && !exists) throw new AppError("Specialization not found.", 404);
    const specializations = (operation === "add"
      ? [...previous, name] : previous.filter((item) => item !== name))
      .sort((left, right) => left.localeCompare(right));
    await transaction.systemConfig.upsert({
      where: { key: configKey },
      create: { key: configKey, value: specializations, updatedById: actor.actorUserId,
        description: "Selectable doctor specializations maintained by administrators." },
      update: { value: specializations, updatedById: actor.actorUserId },
    });
    await transaction.auditTrail.create({ data: {
      ...actor,
      action: operation === "add" ? "DOCTOR_SPECIALIZATION_ADDED" : "DOCTOR_SPECIALIZATION_REMOVED",
      entityType: "SYSTEM_CONFIG", entityId: configKey,
      oldValues: { specializations: previous }, newValues: { specializations, name },
    } });
    return specializations;
  });
}
