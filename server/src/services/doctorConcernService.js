import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { writeAuditTrail } from "./auditService.js";
import { getAssignedDoctorForSecretary } from "./doctorPriceRuleService.js";
import { concernText, normalizeConcernLabel } from "../../../shared/patientConcerns.js";

export const doctorConcernSchema = z.object({
  label: z.string().transform(normalizeConcernLabel)
    .pipe(z.string().min(1, "Enter a concern name.").max(100))
    .refine((label) => label.toLocaleLowerCase("en") !== "other concern", {
      message: "Other concern is already available to every patient.",
    }),
});

function serialize(option) {
  return { id: option.id, label: option.label, updatedAt: option.updatedAt.toISOString() };
}

async function activeConcerns(database, doctorId) {
  const options = await database.doctorConcernOption.findMany({
    where: { doctorId, isActive: true },
    orderBy: [{ label: "asc" }, { id: "asc" }],
  });
  return options.map(serialize);
}

export async function listDoctorConcerns(userId) {
  const doctorId = await getAssignedDoctorForSecretary(userId);
  return activeConcerns(prisma, doctorId);
}

export async function listPatientDoctorConcerns(_patientUserId, doctorId) {
  const doctor = await prisma.doctor.findFirst({
    where: { id: doctorId, user: { status: "ACTIVE", deletedAt: null, role: { code: "DOCTOR", isActive: true } } },
    select: { id: true },
  });
  if (!doctor) throw new AppError("Doctor not found.", 404);
  return activeConcerns(prisma, doctorId);
}

function rejectDuplicateLabel(error) {
  if (error.code === "P2002") {
    throw new AppError("A concern with this name already exists for your doctor.", 409);
  }
  throw error;
}

export async function createDoctorConcern(actor, rawInput) {
  const input = doctorConcernSchema.parse(rawInput);
  return prisma.$transaction(async (transaction) => {
    const doctorId = await getAssignedDoctorForSecretary(actor.actorUserId, transaction);
    const option = await transaction.doctorConcernOption.create({
      data: { ...input, doctorId, createdById: actor.actorUserId, updatedById: actor.actorUserId },
    });
    const concern = serialize(option);
    await writeAuditTrail({ ...actor, database: transaction,
      action: "DOCTOR_CONCERN_CREATED", entityType: "DOCTOR_CONCERN", entityId: option.id,
      newValues: { ...concern, doctorId } });
    return concern;
  }).catch(rejectDuplicateLabel);
}

async function lockActiveConcern(transaction, doctorId, id) {
  const rows = await transaction.$queryRaw`
    SELECT "id" FROM "DoctorConcernOption"
    WHERE "id" = ${id}::uuid AND "doctorId" = ${doctorId}::uuid AND "isActive"
    FOR UPDATE
  `;
  if (!rows.length) throw new AppError("Concern not found for your doctor.", 404);
  return transaction.doctorConcernOption.findUniqueOrThrow({ where: { id } });
}

async function changeDoctorConcern(actor, id, input, action) {
  return prisma.$transaction(async (transaction) => {
    const doctorId = await getAssignedDoctorForSecretary(actor.actorUserId, transaction);
    const before = await lockActiveConcern(transaction, doctorId, id);
    const option = await transaction.doctorConcernOption.update({
      where: { id }, data: {
        ...input, updatedById: actor.actorUserId,
        updatedAt: new Date(Math.max(Date.now(), before.updatedAt.getTime() + 1)),
      },
    });
    await writeAuditTrail({ ...actor, database: transaction,
      action, entityType: "DOCTOR_CONCERN", entityId: id,
      oldValues: { ...serialize(before), doctorId },
      newValues: { ...serialize(option), doctorId, isActive: option.isActive } });
    return serialize(option);
  }).catch(rejectDuplicateLabel);
}

export function updateDoctorConcern(actor, id, rawInput) {
  return changeDoctorConcern(actor, id, doctorConcernSchema.parse(rawInput), "DOCTOR_CONCERN_UPDATED");
}

export function removeDoctorConcern(actor, id) {
  return changeDoctorConcern(actor, id, { isActive: false }, "DOCTOR_CONCERN_REMOVED");
}

export async function resolveBookingConcern(transaction, input, doctorId) {
  if (input.concernSelections === undefined && input.otherConcern === undefined) {
    return input.reasonForVisit;
  }
  const selected = input.concernSelections ?? [];
  const options = selected.length ? await transaction.doctorConcernOption.findMany({
    where: { id: { in: selected.map((selection) => selection.id) }, doctorId, isActive: true },
  }) : [];
  if (options.length !== selected.length || options.some((option) =>
    option.updatedAt.toISOString() !== selected.find((selection) => selection.id === option.id)?.updatedAt)) {
    throw new AppError("The concern choices changed. Review the updated choices and try again.", 409, {
      code: "CONCERN_OPTIONS_CHANGED",
    });
  }
  const text = concernText(options, input.otherConcern);
  if (!text || text.length > 500) {
    throw new AppError(text ? "Patient concern must fit within 500 characters." : "Select a patient concern or describe another concern.", 400);
  }
  return text;
}
