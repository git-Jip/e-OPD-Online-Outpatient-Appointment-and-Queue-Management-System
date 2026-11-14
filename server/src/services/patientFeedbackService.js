import { z } from "zod";
import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
import { accessiblePatientIds } from "./patientRecordAccessService.js";
import { writeAuditTrail } from "./auditService.js";

const uuid = z.string().uuid();
const submissionSchema = z.object({
  appointmentId: uuid,
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).default(""),
  // Accept but ignore the retired checkbox from already-open older clients.
  publicationConsent: z.boolean().optional(),
}).strict();
const dismissSchema = z.object({ appointmentId: uuid }).strict();
const moderationSchema = z.object({
  status: z.enum(["REVIEWED_PRIVATE", "PUBLISHED", "HIDDEN"]),
  moderationNote: z.string().trim().max(1000).default(""),
  revision: z.number().int().nonnegative(),
}).strict();
const pageSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
});
const listSchema = pageSchema.extend({
  id: uuid.optional(),
  status: z.enum(["PENDING_REVIEW", "REVIEWED_PRIVATE", "PUBLISHED", "HIDDEN"]).optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  bookingPath: z.enum(["APPOINTMENT", "SCHEDULE"]).optional(),
  dateFrom: z.iso.date().optional(), dateTo: z.iso.date().optional(),
}).refine(input => !input.dateFrom || !input.dateTo || input.dateFrom <= input.dateTo,
  { message: "The start date must be on or before the end date.", path: ["dateTo"] });
const ownFeedback = row => row ? {
  id: row.id, appointmentId: row.appointmentId, rating: row.rating, comment: row.comment,
  status: row.status, createdAt: row.createdAt,
} : null;

async function accountScope(userId, database) {
  const patientIds = await accessiblePatientIds(userId, database);
  const submitted = await database.patientFeedback.findFirst({
    where: { OR: [{ submittedById: userId }, { patientId: { in: patientIds } }] },
  });
  return { patientIds, submitted };
}

async function eligibleVisits(patientIds, database, appointmentId) {
  const visits = await database.appointment.findMany({
    where: { patientId: { in: patientIds }, source: "ONLINE", status: "COMPLETED", completedAt: { not: null },
      ...(appointmentId ? { id: appointmentId } : {}),
      paymentRecord: { is: { isPosted: true, status: "VERIFIED", verifiedAt: { not: null }, medicalRequestId: null } },
    },
    select: { id: true, patientId: true, appointmentDate: true, bookingPath: true, completedAt: true,
      paymentRecord: { select: { amountDue: true, amountPaid: true, verifiedAt: true } } },
    orderBy: [{ completedAt: "desc" }, { id: "desc" }],
  });
  // VERIFIED is authoritative only for the current, fully settled consultation bill.
  // A verified zero-balance full discount qualifies without a cash transaction.
  return visits.filter(visit => visit.paymentRecord.amountDue.gte(0) &&
    visit.paymentRecord.amountPaid.gte(visit.paymentRecord.amountDue));
}

export async function patientFeedbackState(userId) {
  return prisma.$transaction(async database => {
    const { patientIds, submitted } = await accountScope(userId, database);
    if (submitted) return { submitted: true, feedback: submitted.submittedById === userId ? ownFeedback(submitted) : null,
      eligibleVisits: [], invitation: null };
    const [visits, prompt, policy] = await Promise.all([
      eligibleVisits(patientIds, database),
      database.patientFeedbackPrompt.findUnique({ where: { userId } }),
      database.patientFeedbackPolicy.findUniqueOrThrow({ where: { id: 1 } }),
    ]);
    const present = visit => ({ id: visit.id, appointmentDate: visit.appointmentDate, bookingPath: visit.bookingPath });
    const invited = visits.find(visit => {
      // Either half of eligibility may finish last. A newly verified hospital
      // payment can qualify an earlier consultation without opening Payments.
      const qualifiedAt = Math.max(visit.completedAt.getTime(), visit.paymentRecord.verifiedAt.getTime());
      return qualifiedAt > policy.activatedAt.getTime() &&
        (!prompt || visit.completedAt.getTime() > prompt.dismissedAt.getTime());
    });
    return { submitted: false, feedback: null, eligibleVisits: visits.map(present), invitation: invited ? present(invited) : null };
  }, { isolationLevel: "RepeatableRead" });
}

export async function submitPatientFeedback(context, rawInput) {
  const input = submissionSchema.parse(rawInput);
  try {
    return await runSerializableTransaction(prisma, async database => {
      const { patientIds, submitted } = await accountScope(context.actorUserId, database);
      if (submitted) {
        if (submitted.submittedById !== context.actorUserId) throw new AppError("Feedback has already been submitted for this patient.", 409);
        return { submitted: true, feedback: ownFeedback(submitted) };
      }
      const [visit] = await eligibleVisits(patientIds, database, input.appointmentId);
      if (!visit) throw new AppError("Feedback is available after your online consultation is completed and its final bill is fully settled.", 409);
      const feedback = await database.patientFeedback.create({ data: {
        submittedById: context.actorUserId, patientId: visit.patientId, appointmentId: visit.id,
        rating: input.rating, comment: input.comment || null,
      } });
      await writeAuditTrail({ ...context, database, action: "PATIENT_FEEDBACK_SUBMITTED", entityType: "PATIENT_FEEDBACK",
        entityId: feedback.id, newValues: { status: feedback.status } });
      return { submitted: true, feedback: ownFeedback(feedback) };
    });
  } catch (error) {
    if (error.code === "P2002") throw new AppError("Feedback has already been submitted. Refresh to see the saved response.", 409);
    throw error;
  }
}

export async function dismissPatientFeedback(userId, rawInput) {
  const { appointmentId } = dismissSchema.parse(rawInput);
  return runSerializableTransaction(prisma, async database => {
    const { patientIds, submitted } = await accountScope(userId, database);
    if (submitted) return { dismissed: true };
    const [visit] = await eligibleVisits(patientIds, database, appointmentId);
    if (!visit) throw new AppError("This visit is not eligible for feedback.", 409);
    const dismissedAt = new Date();
    await database.patientFeedbackPrompt.upsert({ where: { userId },
      create: { userId, dismissedAt }, update: { dismissedAt } });
    return { dismissed: true };
  });
}

function summary(groups) {
  const count = groups.reduce((sum, group) => sum + group._count._all, 0);
  const total = groups.reduce((sum, group) => sum + group.rating * group._count._all, 0);
  return { count, average: count ? Math.round(total / count * 10) / 10 : null,
    distribution: [5, 4, 3, 2, 1].map(rating => ({ rating, count: groups.filter(g => g.rating === rating).reduce((sum, g) => sum + g._count._all, 0) })) };
}

export async function listAdminFeedback(rawQuery) {
  const { page, pageSize, id, status, rating, bookingPath, dateFrom, dateTo } = listSchema.parse(rawQuery);
  const where = { ...(id ? { id } : {}), ...(status ? { status } : {}), ...(rating ? { rating } : {}),
    ...(bookingPath ? { appointment: { bookingPath } } : {}),
    ...(dateFrom || dateTo ? { createdAt: {
      ...(dateFrom ? { gte: new Date(`${dateFrom}T00:00:00+08:00`) } : {}),
      ...(dateTo ? { lt: new Date(new Date(`${dateTo}T00:00:00+08:00`).getTime() + 86400000) } : {}),
    } } : {}),
  };
  return prisma.$transaction(async database => {
    const [feedback, groups] = await Promise.all([
      database.patientFeedback.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize,
        select: { id: true, rating: true, comment: true, status: true, revision: true, moderationNote: true,
          createdAt: true, reviewedAt: true,
          patient: { select: { firstName: true, middleName: true, lastName: true, suffix: true } },
          appointment: { select: { id: true, appointmentDate: true, bookingPath: true } },
          reviewedBy: { select: { email: true } },
        } }),
      database.patientFeedback.groupBy({ by: ["rating", "status"], where, _count: { _all: true } }),
    ]);
    return { feedback, summary: { ...summary(groups),
      states: Object.fromEntries(["PENDING_REVIEW", "REVIEWED_PRIVATE", "PUBLISHED", "HIDDEN"].map(state =>
        [state, groups.filter(g => g.status === state).reduce((sum, g) => sum + g._count._all, 0)])) },
    page, pageSize, total: summary(groups).count };
  }, { isolationLevel: "RepeatableRead" });
}

export async function moderatePatientFeedback(context, id, rawInput) {
  uuid.parse(id);
  const input = moderationSchema.parse(rawInput);
  return runSerializableTransaction(prisma, async database => {
    const before = await database.patientFeedback.findUnique({ where: { id } });
    if (!before) throw new AppError("Feedback not found.", 404);
    if (before.revision !== input.revision) throw new AppError("This feedback changed. Reload it before reviewing again.", 409);
    const result = await database.patientFeedback.updateMany({ where: { id, revision: input.revision }, data: {
      status: input.status, moderationNote: input.moderationNote || null,
      reviewedById: context.actorUserId, reviewedAt: new Date(), revision: { increment: 1 },
    } });
    if (result.count !== 1) throw new AppError("This feedback changed. Reload it before reviewing again.", 409);
    await writeAuditTrail({ ...context, database, action: "PATIENT_FEEDBACK_MODERATED", entityType: "PATIENT_FEEDBACK", entityId: id,
      oldValues: { status: before.status }, newValues: { status: input.status, revision: input.revision + 1 } });
    return { updated: true };
  });
}

export async function publicPatientFeedback(rawQuery) {
  const { page, pageSize } = pageSchema.parse(rawQuery);
  const where = { status: "PUBLISHED" };
  return prisma.$transaction(async database => {
    const [rows, groups] = await Promise.all([
      database.patientFeedback.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * pageSize, take: pageSize, select: { id: true, rating: true, comment: true, createdAt: true } }),
      database.patientFeedback.groupBy({ by: ["rating"], where, _count: { _all: true } }),
    ]);
    const month = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "Asia/Manila" });
    return { reviews: rows.map(row => ({ id: row.id, rating: row.rating, comment: row.comment, submittedMonth: month.format(row.createdAt) })),
      summary: summary(groups), page, pageSize, total: summary(groups).count };
  }, { isolationLevel: "RepeatableRead" });
}
