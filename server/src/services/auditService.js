import { prisma } from "../config/prisma.js";

export function requestAuditContext(req) {
  return {
    actorUserId: req.auth.userId,
    ipAddress: req.ip,
    userAgent: req.get("user-agent")?.slice(0, 500) ?? null,
  };
}

export async function writeAuditTrail({
  actorUserId,
  action,
  entityType,
  entityId,
  oldValues,
  newValues,
  ipAddress,
  userAgent,
}) {
  return prisma.auditTrail.create({
    data: {
      actorUserId,
      action,
      entityType,
      entityId: entityId ? String(entityId) : null,
      oldValues: oldValues ?? undefined,
      newValues: newValues ?? undefined,
      ipAddress: ipAddress ?? null,
      userAgent: userAgent ?? null,
    },
  });
}
