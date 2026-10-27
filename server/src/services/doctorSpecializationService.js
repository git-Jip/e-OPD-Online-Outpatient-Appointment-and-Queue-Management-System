import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { normalizeDoctorSpecialization } from "../common/utils/doctorSpecialization.js";

const configKey = "doctor_specializations";
const childConfigKey = "doctor_sub_specializations";
const defaults = ["INTERNAL MEDICINE", "SURGEON", "OB-GYNECOLOGIST", "PEDIATRICIAN", "ENT"];
const childDefaults = { "INTERNAL MEDICINE": ["I.M", "GASTRO", "NEURO", "PULMO", "ENDO", "ONCO", "CARDIO"] };
const canonicalName = (value) => normalizeDoctorSpecialization(value.trim().replace(/\s+/g, " ")).toUpperCase();
const canonicalChildName = (value) => value.trim().replace(/\s+/g, " ").toUpperCase();

export const specializationNameSchema = z.string().trim().min(2).max(150).transform(canonicalName);
const subSpecializationNameSchema = z.string().trim().min(2).max(150).transform(canonicalChildName);

export async function listDoctorSpecializations(database = prisma) {
  const config = await database.systemConfig.findUnique({ where: { key: configKey } });
  if (!config) return [...defaults];
  if (!Array.isArray(config.value) || config.value.some((name) => typeof name !== "string")) {
    throw new AppError("The specialization list could not be loaded.", 503);
  }
  return [...config.value].sort((left, right) => left.localeCompare(right));
}

async function storedSubSpecializations(database) {
  const config = await database.systemConfig.findUnique({ where: { key: childConfigKey } });
  if (!config) return structuredClone(childDefaults);
  if (!config.value || Array.isArray(config.value) || typeof config.value !== "object"
    || Object.values(config.value).some((names) => !Array.isArray(names)
      || names.some((name) => typeof name !== "string"))) {
    throw new AppError("The subspecialization list could not be loaded.", 503);
  }
  return structuredClone(config.value);
}

export async function getDoctorSpecializationCatalog(database = prisma) {
  const [specializations, stored] = await Promise.all([
    listDoctorSpecializations(database), storedSubSpecializations(database),
  ]);
  return { specializations, subSpecializations: Object.fromEntries(specializations.map((name) => [
    name, Object.hasOwn(stored, name) ? [...stored[name]] : [],
  ])) };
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

// Unchanged historical choices remain valid; new choices share the catalog mutation lock.
export async function resolveDoctorSubSpecialization(specialization, value, currentDoctor, transaction) {
  const sameParent = currentDoctor?.specialization === specialization;
  if (value === undefined) return sameParent ? (currentDoctor?.subSpecialization ?? null) : null;
  if (value === null || (typeof value === "string" && !value.trim())) return null;
  if (sameParent && value === currentDoctor?.subSpecialization) return value;
  const parsed = subSpecializationNameSchema.safeParse(value);
  if (!parsed.success) throw new AppError("Choose an available subspecialization.", 400);
  const name = parsed.data;
  await lockCatalog(transaction);
  const catalog = await getDoctorSpecializationCatalog(transaction);
  const children = Object.hasOwn(catalog.subSpecializations, specialization)
    ? catalog.subSpecializations[specialization] : [];
  if (!children.includes(name)) {
    throw new AppError("Choose a subspecialization under the selected specialization. Refresh the list if it has changed.", 400);
  }
  return name;
}

export async function changeDoctorSubSpecialization(actor, parent, value, operation, database = prisma) {
  const specialization = specializationNameSchema.parse(parent);
  const name = subSpecializationNameSchema.parse(value);
  if (!["add", "remove"].includes(operation)) throw new TypeError("Invalid subspecialization action.");
  return database.$transaction(async (transaction) => {
    await lockCatalog(transaction);
    const specializations = await listDoctorSpecializations(transaction);
    if (!specializations.includes(specialization)) throw new AppError("Specialization not found.", 404);
    const stored = await storedSubSpecializations(transaction);
    const previous = Object.hasOwn(stored, specialization) ? stored[specialization] : [];
    const exists = previous.includes(name);
    if (operation === "add" && exists) throw new AppError("This subspecialization already exists.", 409);
    if (operation === "remove" && !exists) throw new AppError("Subspecialization not found.", 404);
    const names = operation === "add" ? [...previous, name] : previous.filter((item) => item !== name);
    const subSpecializations = { ...stored, [specialization]: names };
    await transaction.systemConfig.upsert({
      where: { key: childConfigKey },
      create: { key: childConfigKey, value: subSpecializations, updatedById: actor.actorUserId,
        description: "Selectable doctor subspecializations grouped by specialization." },
      update: { value: subSpecializations, updatedById: actor.actorUserId },
    });
    await transaction.auditTrail.create({ data: {
      ...actor,
      action: operation === "add" ? "DOCTOR_SUB_SPECIALIZATION_ADDED" : "DOCTOR_SUB_SPECIALIZATION_REMOVED",
      entityType: "SYSTEM_CONFIG", entityId: childConfigKey,
      oldValues: { specialization, subSpecializations: previous },
      newValues: { specialization, subSpecializations: names, name },
    } });
    return getDoctorSpecializationCatalog(transaction);
  });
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
