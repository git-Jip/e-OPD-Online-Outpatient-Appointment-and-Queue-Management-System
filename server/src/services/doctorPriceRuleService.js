import { protectClinicService } from "../clinic-outage/writerContext.js";
import { AppError } from "../common/utils/AppError.js";
import { prisma } from "../config/prisma.js";
import { writeAuditTrail } from "./auditService.js";

const priceSetupTemplates = {
  OPD_CONSULTATION: "OPD consultation",
  OPD_SCHEDULE_CONSULTATION: "By schedule consultation",
  REQUEST_MEDICAL_CERTIFICATE: "Medical certificate",
  REQUEST_MEDICAL_ABSTRACT: "Medical abstract",
  REQUEST_PRESCRIPTION_COPY: "Prescription copy",
  REQUEST_LABORATORY_REQUEST: "Laboratory request",
  REQUEST_OTHER: "Other medical request",
};

function categoryForCode(code) {
  if (code.startsWith("REQUEST_") || code.startsWith("MEDICAL_REQUEST")) return "MEDICAL_REQUEST";
  if (code.startsWith("OPD_")) return "APPOINTMENT";
  return null;
}

const appointmentPriceCodes = new Set(["OPD_CONSULTATION", "OPD_SCHEDULE_CONSULTATION"]);

function checkedCategory(code, requestedCategory, existingCategory = null) {
  const inferredCategory = categoryForCode(code);
  if (requestedCategory && inferredCategory && requestedCategory !== inferredCategory) {
    throw new AppError("The selected rate type does not match this service code.", 400);
  }
  if (existingCategory && inferredCategory && existingCategory !== inferredCategory) {
    throw new AppError("The service code cannot change the type of an existing rate.", 400);
  }
  const category = requestedCategory ?? existingCategory ?? inferredCategory;
  if (category === "APPOINTMENT" && !appointmentPriceCodes.has(code)) {
    throw new AppError("Only OPD and by-schedule consultation rates can be billed for appointments.", 400);
  }
  return category;
}

function serialize(rule) {
  return {
    id: rule.id,
    code: rule.code,
    category: rule.category ?? categoryForCode(rule.code),
    name: rule.name,
    description: rule.description ?? "",
    amount: Number(rule.amount),
    isActive: rule.isActive,
    createdAt: rule.createdAt.toISOString(),
    updatedAt: rule.updatedAt.toISOString(),
  };
}

export async function copySharedPricesToDoctor(transaction, doctorId) {
  const shared = await transaction.servicePriceRule.findMany();
  if (shared.length === 0) return;
  await transaction.doctorServicePriceRule.createMany({
    data: shared.map((rule) => ({
      doctorId,
      code: rule.code,
      category: categoryForCode(rule.code),
      name: rule.name,
      description: rule.description,
      amount: rule.amount,
      isActive: rule.isActive,
      createdById: rule.createdById,
      updatedById: rule.updatedById,
    })),
    skipDuplicates: true,
  });
}

export async function backfillMissingDoctorPrices(database = prisma) {
  const [schema] = await database.$queryRaw`SELECT to_regclass('public."LanScopeFence"') IS NOT NULL AS installed`;
  const protectedDoctors = schema.installed ? [...new Set((await database.lanScopeFence.findMany({ select: { scope: { select: { doctorId: true } } } })).map(row => row.scope.doctorId))] : [];
  try { return await database.$executeRaw`
    INSERT INTO "DoctorServicePriceRule" (
      "id", "doctorId", "code", "category", "name", "description", "amount", "isActive",
      "createdById", "updatedById", "createdAt", "updatedAt"
    )
    SELECT gen_random_uuid(), doctor."id", rule."code",
      CASE WHEN left(rule."code", length('REQUEST_')) = 'REQUEST_'
                  OR left(rule."code", length('MEDICAL_REQUEST')) = 'MEDICAL_REQUEST' THEN 'MEDICAL_REQUEST'
           WHEN left(rule."code", length('OPD_')) = 'OPD_' THEN 'APPOINTMENT'
           ELSE NULL END,
      rule."name",
      rule."description", rule."amount", rule."isActive", rule."createdById",
      rule."updatedById", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM "DoctorProfile" doctor CROSS JOIN "ServicePriceRule" rule
    WHERE NOT (doctor.id=ANY(${protectedDoctors}::uuid[]))
    ON CONFLICT ("doctorId", "code") DO NOTHING
  `;
  } catch (error) {
    if (!String(error.message).includes("CLINIC_SCOPE_PAUSED")) throw error;
    console.warn(JSON.stringify({ event: "CLINIC_JOB_SKIPPED", job: "doctor-price-backfill", reason: "CLINIC_SCOPE_PAUSED" }));
    return 0;
  }
}

export async function getAssignedDoctorForSecretary(userId, database = prisma) {
  const secretary = await database.doctorSecretary.findUnique({
    where: { userId },
    select: { isActive: true, assignedDoctorId: true },
  });
  if (!secretary?.isActive || !secretary.assignedDoctorId) {
    throw new AppError("Secretary assignment not found.", 403);
  }
  return secretary.assignedDoctorId;
}

export async function listDoctorPriceRules(userId) {
  const doctorId = await getAssignedDoctorForSecretary(userId);
  const [doctor, rules] = await Promise.all([
    prisma.doctor.findUnique({ where: { id: doctorId }, select: { firstName: true, middleName: true, lastName: true, suffix: true } }),
    prisma.doctorServicePriceRule.findMany({
      where: { doctorId },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
    }),
  ]);
  return {
    doctorId,
    doctorName: [doctor?.firstName, doctor?.middleName, doctor?.lastName, doctor?.suffix].filter(Boolean).join(" "),
    priceRules: rules.filter((rule) => !rule.removedAt).map(serialize),
    removedRules: rules.filter((rule) => rule.removedAt).map(serialize),
  };
}

async function createDoctorPriceRuleClinicImplementation(actor, input) {
  const doctorId = await getAssignedDoctorForSecretary(actor.actorUserId);
  const category = checkedCategory(input.code, input.category);
  let rule;
  let restoredFrom = null;
  try {
    rule = await prisma.doctorServicePriceRule.create({
      data: {
        doctorId,
        code: input.code,
        category,
        name: input.name,
        description: input.description || null,
        amount: input.amount,
        isActive: input.isActive,
        createdById: actor.actorUserId,
        updatedById: actor.actorUserId,
      },
    });
  } catch (error) {
    if (error.code === "P2002") {
      const removed = await prisma.doctorServicePriceRule.findUnique({
        where: { doctorId_code: { doctorId, code: input.code } },
      });
      if (!removed?.removedAt) {
        throw new AppError("That price code is already in use for this doctor.", 409);
      }
      const restored = await prisma.doctorServicePriceRule.updateMany({
        where: { id: removed.id, doctorId, removedAt: { not: null } },
        data: {
          name: input.name,
          category: category ?? removed.category,
          description: input.description || null,
          amount: input.amount,
          isActive: input.isActive,
          removedAt: null,
          updatedById: actor.actorUserId,
        },
      });
      if (restored.count !== 1) {
        throw new AppError("That price code is already in use for this doctor.", 409);
      }
      rule = await prisma.doctorServicePriceRule.findUniqueOrThrow({
        where: { id: removed.id },
      });
      restoredFrom = removed;
    } else {
      throw error;
    }
  }
  const result = serialize(rule);
  await writeAuditTrail({
    ...actor,
    action: restoredFrom ? "DOCTOR_PRICE_RULE_RESTORED" : "DOCTOR_PRICE_RULE_CREATED",
    entityType: "DOCTOR_PRICE_RULE",
    entityId: rule.id,
    ...(restoredFrom ? { oldValues: { ...serialize(restoredFrom), doctorId, removedAt: restoredFrom.removedAt.toISOString() } } : {}),
    newValues: { ...result, doctorId },
  });
  return result;
}

async function updateDoctorPriceRuleClinicImplementation(actor, ruleId, input) {
  const doctorId = await getAssignedDoctorForSecretary(actor.actorUserId);
  const existing = await prisma.doctorServicePriceRule.findFirst({
    where: { id: ruleId, doctorId, removedAt: null },
  });
  if (!existing) throw new AppError("Price rule not found for your doctor.", 404);
  const data = { updatedById: actor.actorUserId };
  for (const field of ["code", "name", "amount", "isActive"]) {
    if (input[field] !== undefined) data[field] = input[field];
  }
  if (input.description !== undefined) data.description = input.description || null;
  if (existing.category && input.category && existing.category !== input.category) {
    throw new AppError("The type of an existing rate cannot be changed.", 409);
  }
  const category = checkedCategory(input.code ?? existing.code, input.category, existing.category);
  if (category !== existing.category) data.category = category;
  let updated;
  try {
    updated = await prisma.doctorServicePriceRule.update({
      where: { id: existing.id, doctorId, removedAt: null },
      data,
    });
  } catch (error) {
    if (error.code === "P2002") throw new AppError("That price code is already in use for this doctor.", 409);
    if (error.code === "P2025") throw new AppError("Price rule not found for your doctor.", 404);
    throw error;
  }
  const result = serialize(updated);
  await writeAuditTrail({ ...actor, action: "DOCTOR_PRICE_RULE_UPDATED", entityType: "DOCTOR_PRICE_RULE", entityId: updated.id, oldValues: { ...serialize(existing), doctorId }, newValues: { ...result, doctorId } });
  return result;
}

async function removeDoctorPriceRuleClinicImplementation(actor, ruleId) {
  const doctorId = await getAssignedDoctorForSecretary(actor.actorUserId);
  await prisma.$transaction(async (transaction) => {
    const existing = await transaction.doctorServicePriceRule.findFirst({
      where: { id: ruleId, doctorId, removedAt: null },
    });
    if (!existing) throw new AppError("Price rule not found for your doctor.", 404);

    const removedAt = new Date();
    const removed = await transaction.doctorServicePriceRule.updateMany({
      where: { id: ruleId, doctorId, removedAt: null },
      data: { removedAt, isActive: false, updatedById: actor.actorUserId },
    });
    if (removed.count !== 1) throw new AppError("Price rule not found for your doctor.", 404);

    await writeAuditTrail({
      ...actor,
      database: transaction,
      action: "DOCTOR_PRICE_RULE_REMOVED",
      entityType: "DOCTOR_PRICE_RULE",
      entityId: ruleId,
      oldValues: { ...serialize(existing), doctorId },
      newValues: { doctorId, code: existing.code, removedAt: removedAt.toISOString() },
    });
  });
}

async function removeDoctorPriceTemplateClinicImplementation(actor, code) {
  if (!Object.hasOwn(priceSetupTemplates, code)) {
    throw new AppError("Price setup item not found.", 404);
  }
  const doctorId = await getAssignedDoctorForSecretary(actor.actorUserId);
  await prisma.$transaction(async (transaction) => {
    const existing = await transaction.doctorServicePriceRule.findUnique({
      where: { doctorId_code: { doctorId, code } },
    });
    if (existing?.removedAt) return;

    const removedAt = new Date();
    const removed = await transaction.doctorServicePriceRule.upsert({
      where: { doctorId_code: { doctorId, code } },
      create: {
        doctorId, code, category: categoryForCode(code), name: priceSetupTemplates[code], amount: 0,
        isActive: false, removedAt,
        createdById: actor.actorUserId, updatedById: actor.actorUserId,
      },
      update: { removedAt, isActive: false, updatedById: actor.actorUserId },
    });
    await writeAuditTrail({
      ...actor,
      database: transaction,
      action: "DOCTOR_PRICE_RULE_REMOVED",
      entityType: "DOCTOR_PRICE_RULE",
      entityId: removed.id,
      oldValues: existing ? { ...serialize(existing), doctorId } : null,
      newValues: { doctorId, code, removedAt: removedAt.toISOString() },
    });
  });
}

export const createDoctorPriceRule = protectClinicService(createDoctorPriceRuleClinicImplementation, "actorDoctor:0");

export const updateDoctorPriceRule = protectClinicService(updateDoctorPriceRuleClinicImplementation, "rate:1");

export const removeDoctorPriceRule = protectClinicService(removeDoctorPriceRuleClinicImplementation, "rate:1");

export const removeDoctorPriceTemplate = protectClinicService(removeDoctorPriceTemplateClinicImplementation, "actorDoctor:0");
