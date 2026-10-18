import { AppError } from "../common/utils/AppError.js";
import { prisma } from "../config/prisma.js";
import { writeAuditTrail } from "./auditService.js";

function serialize(rule) {
  return {
    id: rule.id,
    code: rule.code,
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
  return database.$executeRaw`
    INSERT INTO "DoctorServicePriceRule" (
      "id", "doctorId", "code", "name", "description", "amount", "isActive",
      "createdById", "updatedById", "createdAt", "updatedAt"
    )
    SELECT gen_random_uuid(), doctor."id", rule."code", rule."name",
      rule."description", rule."amount", rule."isActive", rule."createdById",
      rule."updatedById", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM "DoctorProfile" doctor CROSS JOIN "ServicePriceRule" rule
    ON CONFLICT ("doctorId", "code") DO NOTHING
  `;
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
  return { doctorId, doctorName: [doctor?.firstName, doctor?.middleName, doctor?.lastName, doctor?.suffix].filter(Boolean).join(" "), priceRules: rules.map(serialize) };
}

export async function createDoctorPriceRule(actor, input) {
  const doctorId = await getAssignedDoctorForSecretary(actor.actorUserId);
  let rule;
  try {
    rule = await prisma.doctorServicePriceRule.create({
      data: {
        doctorId,
        code: input.code,
        name: input.name,
        description: input.description || null,
        amount: input.amount,
        isActive: input.isActive,
        createdById: actor.actorUserId,
        updatedById: actor.actorUserId,
      },
    });
  } catch (error) {
    if (error.code === "P2002") throw new AppError("That price code is already in use for this doctor.", 409);
    throw error;
  }
  const result = serialize(rule);
  await writeAuditTrail({ ...actor, action: "DOCTOR_PRICE_RULE_CREATED", entityType: "DOCTOR_PRICE_RULE", entityId: rule.id, newValues: { ...result, doctorId } });
  return result;
}

export async function updateDoctorPriceRule(actor, ruleId, input) {
  const doctorId = await getAssignedDoctorForSecretary(actor.actorUserId);
  const existing = await prisma.doctorServicePriceRule.findFirst({ where: { id: ruleId, doctorId } });
  if (!existing) throw new AppError("Price rule not found for your doctor.", 404);
  const data = { updatedById: actor.actorUserId };
  for (const field of ["code", "name", "amount", "isActive"]) {
    if (input[field] !== undefined) data[field] = input[field];
  }
  if (input.description !== undefined) data.description = input.description || null;
  let updated;
  try {
    updated = await prisma.doctorServicePriceRule.update({ where: { id: existing.id }, data });
  } catch (error) {
    if (error.code === "P2002") throw new AppError("That price code is already in use for this doctor.", 409);
    throw error;
  }
  const result = serialize(updated);
  await writeAuditTrail({ ...actor, action: "DOCTOR_PRICE_RULE_UPDATED", entityType: "DOCTOR_PRICE_RULE", entityId: updated.id, oldValues: { ...serialize(existing), doctorId }, newValues: { ...result, doctorId } });
  return result;
}
