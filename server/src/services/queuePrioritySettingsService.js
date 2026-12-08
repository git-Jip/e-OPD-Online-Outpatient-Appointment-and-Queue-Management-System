import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { getBusinessDateText } from "../common/utils/date.js";
import { runSerializableTransaction } from "../common/utils/transaction.js";
import { writeAuditTrail } from "./auditService.js";
import { rebalanceWaitingPriority } from "../../../shared/queueOrder.js";

export async function updateQueuePriorityInterval(context, { priorityInterval, expectedPriorityInterval }) {
  return runSerializableTransaction(prisma, async transaction => {
    const secretary = await transaction.doctorSecretary.findUnique({ where: { userId: context.actorUserId },
      select: { isActive: true, assignedDoctorId: true } });
    if (!secretary?.isActive || !secretary.assignedDoctorId) throw new AppError("Doctor profile not found for this account.", 404);
    // New arrivals take a compatible key-share lock before reading this policy.
    // A session created concurrently is either included below or inherits the
    // committed interval, rather than accidentally retaining the old default.
    await transaction.$queryRaw`SELECT "id" FROM "DoctorProfile" WHERE "id" = ${secretary.assignedDoctorId}::uuid FOR UPDATE`;
    const doctor = await transaction.doctor.findUniqueOrThrow({ where: { id: secretary.assignedDoctorId }, select: { id: true, priorityInterval: true } });
    if (doctor.priorityInterval === priorityInterval) return { priorityInterval, affectedSessions: 0 };
    if (doctor.priorityInterval !== expectedPriorityInterval) {
      throw new AppError("The priority interval changed. Close and reopen settings to review the latest value.", 409);
    }
    const today = new Date(`${getBusinessDateText()}T00:00:00.000Z`);
    const sessions = await transaction.queueSession.findMany({
      where: { doctorId: doctor.id, queueDate: { gte: today }, status: { in: ["OPEN", "PAUSED"] } },
      select: { id: true }, orderBy: { id: "asc" },
    });
    const before = [], after = [];
    for (const { id } of sessions) {
      await transaction.$queryRaw`SELECT "id" FROM "QueueSession" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const session = await transaction.queueSession.findUniqueOrThrow({ where: { id },
        include: { queues: { include: { appointment: true, priorityRequest: true } } } });
      const scheduleQueueOrder = rebalanceWaitingPriority(session.queues, { ...session, priorityInterval }).map(entry => entry.id);
      before.push({ id, priorityInterval: session.priorityInterval, scheduleQueueOrder: session.scheduleQueueOrder });
      after.push({ id, priorityInterval, scheduleQueueOrder });
      await transaction.queueSession.update({ where: { id }, data: { priorityInterval, scheduleQueueOrder } });
    }
    await transaction.doctor.update({ where: { id: doctor.id }, data: { priorityInterval } });
    await writeAuditTrail({ database: transaction, ...context, action: "QUEUE_PRIORITY_INTERVAL_UPDATED", entityType: "DOCTOR", entityId: doctor.id,
      oldValues: { priorityInterval: doctor.priorityInterval, sessions: before },
      newValues: { priorityInterval, sessions: after } });
    return { priorityInterval, affectedSessions: sessions.length };
  });
}
