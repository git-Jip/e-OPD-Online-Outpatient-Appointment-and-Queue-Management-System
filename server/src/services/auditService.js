import { createHash, createHmac, randomBytes } from "node:crypto";
import { prisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { auditContext } from "../config/auditContext.js";
import { auditReason, changedAuditFields, sanitizeAuditValues } from "../security/auditPrivacy.js";

export function requestAuditContext(req) {
  return {
    actorUserId: req.auth.userId,
    actorRole: req.auth.role,
    requestId: req.auditRequestId,
    ipAddress: req.ip,
    userAgent: req.get("user-agent")?.slice(0, 500) ?? null,
  };
}

export async function writeAuditTrail({
  database = prisma,
  actorUserId,
  action,
  entityType,
  entityId,
  oldValues,
  newValues,
  ipAddress,
  userAgent,
  actorRole,
  actorLabel,
  outcome,
  reason,
  changedFields,
  requestId,
  eventKey,
}) {
  return database.auditTrail.create({
    data: {
      actorUserId,
      action,
      entityType,
      entityId: entityId ? String(entityId) : null,
      oldValues: oldValues ?? undefined,
      newValues: newValues ?? undefined,
      ipAddress: ipAddress ?? null,
      userAgent: userAgent ?? null,
      ...(actorRole ? { actorRole } : {}),
      ...(actorLabel ? { actorLabel } : {}),
      ...(outcome ? { outcome } : {}),
      ...(reason ? { reason: auditReason(reason) } : {}),
      ...(changedFields ? { changedFields } : {}),
      ...(requestId ? { requestId } : {}),
      ...(eventKey ? { eventKey } : {}),
    },
  });
}

export async function auditRecordChange({ database = prisma, actorUserId, action, entityType, entityId, before, after, fields, reason }) {
  const pick = record => record == null ? null : Object.fromEntries(fields.map(key => [key, record[key] ?? null]));
  const oldValues = pick(before);
  const newValues = pick(after);
  const changedFields = before && after ? changedAuditFields(oldValues, newValues) : fields;
  if (before && after && !changedFields.length) return null;
  return writeAuditTrail({ database, actorUserId, action, entityType, entityId, oldValues, newValues, changedFields, reason });
}

// Stable, secret-keyed fingerprints make concurrent/repeated reads and restored
// sessions idempotent without placing usable session IDs in the audit trail.
export function auditEventKey(...parts) {
  return createHmac("sha256", env.JWT_SECRET).update(JSON.stringify(parts)).digest("hex");
}

export async function recordAuditOnce(data, database = prisma) {
  const { oldValues, newValues, ...rest } = data;
  return database.auditTrail.createMany({ skipDuplicates: true, data: [{ ...rest,
    ...(oldValues == null ? {} : { oldValues: sanitizeAuditValues(oldValues) }),
    ...(newValues == null ? {} : { newValues: sanitizeAuditValues(newValues) }),
  }] });
}

export async function auditSensitiveAccess(req, entityType, ids, action = `${entityType}_VIEWED`, database = prisma) {
  if (!req.auth?.userId) return;
  const bucket = Math.floor(Date.now() / (15 * 60 * 1000));
  const data = [...new Set(ids.filter(Boolean))].map(entityId => ({ ...requestAuditContext(req),
    action, entityType, entityId: String(entityId), outcome: "SUCCESS",
    eventKey: auditEventKey("sensitive-access", req.auth.userId, req.auth.authSessionId ?? "legacy", action, entityType, entityId, bucket),
    newValues: { access: "AUTHORIZED_READ" },
  }));
  if (data.length) await database.auditTrail.createMany({ data, skipDuplicates: true });
}

export async function auditAuthenticatedSession(req, user, sessionId, database = prisma) {
  const scope = auditContext.getStore();
  if (scope) scope.req.auth = { ...scope.req.auth, userId: user.id, role: user.role };
  await recordAuditOnce({ actorUserId: user.id, actorRole: user.role,
    actorLabel: user.displayName ?? user.email, action: "AUTH_SIGN_IN_SUCCEEDED", entityType: "USER",
    entityId: user.id, outcome: "SUCCESS", ipAddress: req.ip, userAgent: req.get("user-agent")?.slice(0, 500),
    eventKey: auditEventKey("sign-in", user.id, sessionId),
  }, database);
}

/* Suppresses repeat audit rows for an unchanged lookup.
 *
 * Live-as-you-type search would otherwise write one row per settled keystroke,
 * which both bloats the table and buries the real lookups in noise. The dedupe
 * is server-side because a "this one counts" flag from the browser could
 * simply be withheld, which is worthless for an audit trail.
 *
 * The fingerprint NEVER leaves this process. It is deliberately not stored in
 * AuditTrail, logged, or returned: a persisted salt would turn the hash into a
 * correlation key, and the space of Filipino given and family names is small
 * enough to brute-force offline from a database dump -- which would make a
 * stored hash effectively equivalent to storing the search term itself. That
 * is the whole reason this lives in memory.
 *
 * Failure modes all fail OPEN toward more auditing, which is the correct
 * direction: over-logging costs storage, under-logging costs an accountability
 * record. After a restart the map is empty, so the first search is written
 * again; with multiple instances each process keeps its own map.
 */
const processSalt = randomBytes(32);
const recentAudits = new Map();
const MAX_TRACKED_ACTORS = 500;

export function fingerprintAuditValue(value) {
  return createHash("sha256")
    .update(processSalt)
    .update("\0")
    .update(value)
    .digest("base64")
    .slice(0, 22);
}

/**
 * @returns {boolean} true when this occurrence should be written.
 */
export function shouldWriteRepeatedAudit({
  actorUserId,
  action,
  fingerprint,
  windowMs,
}) {
  const key = `${action}:${actorUserId}`;
  const now = Date.now();
  const previous = recentAudits.get(key);

  if (previous && previous.expiresAt > now && previous.fingerprint === fingerprint) {
    // Sliding: continued activity on the same lookup keeps it suppressed.
    previous.expiresAt = now + windowMs;
    return false;
  }

  // Lazy eviction -- the map is bounded by concurrently active users, so a
  // dedicated timer would not earn its shutdown plumbing.
  if (recentAudits.size > MAX_TRACKED_ACTORS) {
    for (const [trackedKey, entry] of recentAudits) {
      if (entry.expiresAt <= now) {
        recentAudits.delete(trackedKey);
      }
    }
  }

  recentAudits.set(key, { fingerprint, expiresAt: now + windowMs });
  return true;
}
