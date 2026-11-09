import { prisma } from "../config/prisma.js";
import { AppError } from "../common/utils/AppError.js";
import { auditCategories } from "../../../shared/audit.js";
import { sanitizeAuditValues } from "../security/auditPrivacy.js";

export function auditTrailWhere(query) {
  const category = auditCategories.find(item => item.value === query.category);
  return {
    action: query.action ? query.exact === "true" ? query.action : { contains: query.action, mode: "insensitive" } : { not: "API_HEARTBEAT" },
    entityType: query.entityType ? query.exact === "true" ? query.entityType : { contains: query.entityType, mode: "insensitive" } : undefined,
    outcome: query.outcome,
    actorRole: query.actorRole,
    ...(query.dateFrom || query.dateTo ? { createdAt: {
      ...(query.dateFrom ? { gte: new Date(`${query.dateFrom}T00:00:00+08:00`) } : {}),
      ...(query.dateTo ? { lt: new Date(new Date(`${query.dateTo}T00:00:00+08:00`).getTime() + 86400000) } : {}),
    } } : {}),
    ...(category ? {
      OR: [
        ...category.prefixes.map(prefix => ({ action: { startsWith: prefix } })),
        ...(category.actions?.length ? [{ action: { in: category.actions } }] : []),
      ],
      ...(category.excludedActions?.length ? { NOT: { action: { in: category.excludedActions } } } : {}),
    } : {}),
  };
}

export async function readAuditTrailPage(query, database = prisma) {
  const limit = query.limit ?? 20;
  if (query.cursor && !await database.auditTrail.findUnique({ where: { id: query.cursor }, select: { id: true } })) {
    throw new AppError("Audit page cursor is invalid. Return to the first page.", 400);
  }
  const rows = await database.auditTrail.findMany({
    where: auditTrailWhere(query), orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {}), take: limit + 1,
    include: { actor: { select: { id: true, email: true } } },
  });
  const auditTrails = rows.slice(0, limit).map(log => ({
    id: log.id, action: log.action, entityType: log.entityType, entityId: log.entityId,
    actorRole: log.actorRole ?? null, actorLabel: log.actorLabel ?? null,
    outcome: log.outcome ?? "UNKNOWN", reason: log.reason ?? null,
    changedFields: log.changedFields ?? [], requestId: log.requestId ?? null,
    oldValues: sanitizeAuditValues(log.oldValues), newValues: sanitizeAuditValues(log.newValues),
    ipAddress: log.ipAddress, userAgent: log.userAgent,
    actor: log.actor ? { ...log.actor, name: log.actorLabel ?? log.actor.email } : null,
    createdAt: log.createdAt.toISOString(),
  }));
  return { auditTrails, nextCursor: rows.length > limit ? auditTrails.at(-1)?.id ?? null : null };
}
