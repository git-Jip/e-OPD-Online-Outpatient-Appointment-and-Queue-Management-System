import { auditContext } from "../config/auditContext.js";
import { auditReason, changedAuditFields, sanitizeAuditValues } from "../security/auditPrivacy.js";

export function createAuditExtension(lookupActor) {
  async function prepare(data) {
    const scope = auditContext.getStore();
    const auth = scope?.req?.auth;
    let actor = null;
    if (data.actorUserId) {
      const actors = scope?.actors ?? new Map();
      if (!actors.has(data.actorUserId)) actors.set(data.actorUserId, lookupActor(data.actorUserId));
      actor = await actors.get(data.actorUserId);
    }
    const identity = actor?.patient ?? actor?.doctor ?? actor?.doctorSecretary ?? actor?.opdStaff ?? actor?.administrator;
    const label = identity ? [identity.firstName, identity.middleName, identity.lastName, identity.suffix].filter(Boolean).join(" ") : actor?.email;
    return {
      ...data,
      actorRole: data.actorRole ?? (auth?.userId === data.actorUserId ? auth?.role : actor?.role?.code) ?? null,
      actorLabel: data.actorLabel ?? label?.slice(0, 350) ?? null,
      outcome: data.outcome ?? "SUCCESS",
      reason: auditReason(data.reason ?? data.newValues?.reason ?? data.newValues?.rejectionReason),
      requestId: data.requestId ?? scope?.requestId ?? null,
      ipAddress: data.ipAddress ?? scope?.req?.ip ?? null,
      userAgent: (data.userAgent ?? scope?.req?.get("user-agent"))?.slice(0, 500) ?? null,
      changedFields: data.changedFields ?? changedAuditFields(data.oldValues, data.newValues),
      oldValues: data.oldValues == null ? undefined : sanitizeAuditValues(data.oldValues),
      newValues: data.newValues == null ? undefined : sanitizeAuditValues(data.newValues),
    };
  }
  return {
    name: "eopd-audit-metadata-and-privacy",
    query: { auditTrail: {
      async create({ args, query }) { return query({ ...args, data: await prepare(args.data) }); },
      async createMany({ args, query }) {
        const data = await Promise.all((Array.isArray(args.data) ? args.data : [args.data]).map(prepare));
        return query({ ...args, data });
      },
    } },
  };
}
