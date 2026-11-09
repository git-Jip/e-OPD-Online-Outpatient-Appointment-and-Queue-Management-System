import { ZodError } from "zod";
import { writeAuditTrail } from "./auditService.js";

const modules = [
  [/\/auth\//u, "AUTH"], [/\/certificates(?:\/|$)/u, "MEDICAL_CERTIFICATE"],
  [/\/medical-requests(?:\/|$)/u, "MEDICAL_REQUEST"], [/\/payments(?:\/|$)/u, "PAYMENT"],
  [/\/patients(?:\/|$)|\/record-claims(?:\/|$)/u, "PATIENT"], [/\/appointments(?:\/|$)/u, "APPOINTMENT"],
  [/\/queue(?:\/|$)|\/priority(?:\/|$)/u, "QUEUE"], [/\/schedules(?:\/|$)/u, "DOCTOR_SCHEDULE"],
  [/\/users(?:\/|$)|\/permissions(?:\/|$)/u, "USER"], [/\/reports(?:\/|$)/u, "REPORT"],
  [/\/audit-trail(?:\/|$)/u, "AUDIT_TRAIL"],
  [/\/backups(?:\/|$)/u, "BACKUP"], [/\/profile(?:\/|$)/u, "PROFILE"],
];

export async function auditRequestFailure(error, req, recordFailure = writeAuditTrail) {
  if (req.auditFailureRecorded) return;
  const path = req.originalUrl?.split("?")[0] ?? "";
  if (!path.startsWith("/api/") || path.startsWith("/api/certificates/verify/")) return;
  const status = error instanceof ZodError || error.name === "MulterError" ? 400
    : ["JsonWebTokenError", "TokenExpiredError"].includes(error.name) ? 401 : error.statusCode ?? 500;
  const denied = [401, 403].includes(status);
  const module = modules.find(([pattern]) => pattern.test(path))?.[1];
  if (!module || (!denied && req.method === "GET" && !/\/document$|\/download$/u.test(path))) return;
  const id = path.split("/").find(segment => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(segment));
  try {
    await recordFailure({ actorUserId: req.auth?.userId ?? null,
      actorRole: req.auth?.role, requestId: req.auditRequestId,
      action: denied ? "AUTH_ACCESS_DENIED" : `${module}_ACTION_FAILED`,
      entityType: module, entityId: id ?? null, outcome: denied ? "DENIED" : "FAILED",
      newValues: { statusCode: status, method: req.method,
        route: typeof req.route?.path === "string" ? req.route.path : null,
        errorCode: /^[A-Z_0-9]{1,100}$/u.test(error.details?.code ?? "") ? error.details.code : null },
      ipAddress: req.ip, userAgent: req.get?.("user-agent")?.slice(0, 500),
    });
    req.auditFailureRecorded = true;
  } catch {
    // Denied access stays denied if the database is unavailable. Emit only safe
    // metadata to the operational log; never include the submitted credentials.
    console.error("Unable to record audit failure", { requestId: req.auditRequestId, status, module });
  }
}
