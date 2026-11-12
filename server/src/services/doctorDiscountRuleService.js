import { randomUUID } from "node:crypto";
import { AppError } from "../common/utils/AppError.js";
import { prisma } from "../config/prisma.js";
import { writeAuditTrail } from "./auditService.js";
import { getAssignedDoctorForSecretary } from "./doctorPriceRuleService.js";

function serialize(rule) {
  return {
    id: rule.id,
    name: rule.name,
    valueType: rule.valueType,
    value: Number(rule.value),
    isActive: rule.isActive,
  };
}

export async function listDoctorDiscountRules(userId) {
  const doctorId = await getAssignedDoctorForSecretary(userId);
  const rules = await prisma.discountRule.findMany({
    where: { doctorId, isActive: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
  });
  return rules.map(serialize);
}

async function lockActiveRule(transaction, doctorId, ruleId) {
  const rows = await transaction.$queryRaw`
    SELECT "id" FROM "DiscountRule"
    WHERE "id" = ${ruleId}::uuid AND "doctorId" = ${doctorId}::uuid AND "isActive"
    FOR UPDATE
  `;
  if (rows.length === 0) throw new AppError("Discount rule not found for your doctor.", 404);
  return transaction.discountRule.findUniqueOrThrow({ where: { id: ruleId } });
}

function rejectDuplicateName(error) {
  if (error.code === "P2002") {
    throw new AppError("A discount with this name already exists for your doctor.", 409);
  }
  throw error;
}

export async function createDoctorDiscountRule(actor, input) {
  return prisma.$transaction(async (transaction) => {
    const doctorId = await getAssignedDoctorForSecretary(actor.actorUserId, transaction);
    const rule = await transaction.discountRule.create({
      data: {
        ...input,
        doctorId,
        code: `DOCTOR_${randomUUID()}`,
        createdById: actor.actorUserId,
        requiresVerification: false,
      },
    });
    const result = serialize(rule);
    await writeAuditTrail({
      ...actor,
      database: transaction,
      action: "DOCTOR_DISCOUNT_RULE_CREATED",
      entityType: "DOCTOR_DISCOUNT_RULE",
      entityId: rule.id,
      newValues: { ...result, doctorId },
    });
    return result;
  }).catch(rejectDuplicateName);
}

export async function updateDoctorDiscountRule(actor, ruleId, input) {
  return prisma.$transaction(async (transaction) => {
    const doctorId = await getAssignedDoctorForSecretary(actor.actorUserId, transaction);
    const existing = await lockActiveRule(transaction, doctorId, ruleId);
    const updated = await transaction.discountRule.update({
      where: { id: ruleId },
      data: input,
    });
    const result = serialize(updated);
    await writeAuditTrail({
      ...actor,
      database: transaction,
      action: "DOCTOR_DISCOUNT_RULE_UPDATED",
      entityType: "DOCTOR_DISCOUNT_RULE",
      entityId: ruleId,
      oldValues: { ...serialize(existing), doctorId },
      newValues: { ...result, doctorId },
    });
    return result;
  }).catch(rejectDuplicateName);
}

export async function removeDoctorDiscountRule(actor, ruleId) {
  await prisma.$transaction(async (transaction) => {
    const doctorId = await getAssignedDoctorForSecretary(actor.actorUserId, transaction);
    const existing = await lockActiveRule(transaction, doctorId, ruleId);
    const removed = await transaction.discountRule.update({
      where: { id: ruleId },
      data: { isActive: false },
    });
    await writeAuditTrail({
      ...actor,
      database: transaction,
      action: "DOCTOR_DISCOUNT_RULE_REMOVED",
      entityType: "DOCTOR_DISCOUNT_RULE",
      entityId: ruleId,
      oldValues: { ...serialize(existing), doctorId },
      newValues: { ...serialize(removed), doctorId },
    });
  });
}
