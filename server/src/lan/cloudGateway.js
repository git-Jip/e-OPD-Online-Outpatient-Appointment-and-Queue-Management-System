import { Router, raw } from "express";

// Fixed destination only. Cloud identity, MFA and domain authorization remain
// authoritative. Appliance cookies and provider credentials never cross this proxy.
const allowed = /^\/(?:health|auth\/(?:clerk\/sync|me|mfa\/(?:status|enroll|confirm|verify|recover|step-up|revoke))|dashboard(?:\/[^?#]*)?|notifications(?:\/[^?#]*)?|doctors(?:\/[^?#]*)?|doctor(?:\/[^?#]*)?|staff(?:\/[^?#]*)?|clinic-outage\/v1\/(?:preparations|registration-reviews\/[a-f0-9-]{36}|reconciliation\/[a-f0-9-]{36}\/[1-9]\d*(?:\/(?:receipt|provider)\/[a-f0-9-]{36})?))$/;
const filePath = /^\/(?:doctor\/(?:medical-requests|priority-requests)\/[a-f0-9-]{36}\/document|staff\/(?:priority-requests\/[a-f0-9-]{36}\/document|reports\/[a-f0-9-]{36}\/download))$/;
const uploadPath = /^\/doctor\/medical-requests\/[a-f0-9-]{36}\/document$/;
export function createCloudGateway({ cloudOrigin, origin, database, request = fetch }) {
  const router = Router({ caseSensitive: true, strict: true });
  router.use(raw({ type: () => true, limit: "6mb" }));
  router.use(async (req, res) => {
    if (!allowed.test(req.path) || /%2f|%5c|%2e|\\|\/\/|(?:^|\/)\.{1,2}(?:\/|$)/i.test(req.path) ||
        !["GET", "POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return res.status(404).json({ code: "CLOUD_ROUTE_NOT_ALLOWED" });
    const upload = req.method === "POST" && uploadPath.test(req.path) && req.is("multipart/form-data");
    if (req.method !== "GET" && (req.get("Origin") !== origin || !req.is("application/json") && !upload)) return res.status(403).json({ code: "LAN_ORIGIN_CSRF_REQUIRED" });
    try {
      const recovery = req.path.startsWith("/auth/") || /^\/clinic-outage\/v1\/(?:reconciliation|registration-reviews)\//.test(req.path);
      if (req.method !== "GET" && !recovery && await database.prisma.localScope.count({ where: { OR: [{ state: "LOCAL" },
        { state: "SEALED", OR: [{ handover: { is: null } }, { handover: { is: { completed: false } } }] }] } })) {
        return res.status(409).json({ code: "CLINIC_SCOPE_PAUSED", message: "Clinic changes must be checked before online work resumes." });
      }
      const target = new URL(`/api${req.url}`, cloudOrigin);
      if (target.origin !== cloudOrigin || target.pathname !== `/api${req.path}` || !allowed.test(target.pathname.slice(4))) throw new Error("Invalid cloud destination.");
      const headers = { Accept: "application/json", Origin: origin };
      const authorization = req.get("Authorization");
      if (authorization) headers.Authorization = authorization;
      if (req.is("application/json")) headers["Content-Type"] = "application/json";
      if (upload) headers["Content-Type"] = req.get("Content-Type");
      const response = await request(target, { method: req.method, headers, body: req.method === "GET" ? undefined : req.body,
        redirect: "error", signal: AbortSignal.timeout(15000) });
      const contentType = response.headers.get("content-type") ?? "";
      const file = req.method === "GET" && filePath.test(req.path) && /^(?:application\/pdf|image\/png|image\/jpeg)(?:;|$)/.test(contentType);
      if (!file && !contentType.includes("application/json")) throw new Error("Unexpected cloud reply.");
      const chunks = []; let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > 12 * 1024 * 1024) throw new Error("Cloud response exceeds bound.");
        chunks.push(chunk);
      }
      if (file && response.headers.get("content-disposition")) res.set("Content-Disposition", response.headers.get("content-disposition"));
      res.status(response.status).type(file ? contentType : "application/json").send(Buffer.concat(chunks));
    } catch { res.status(503).json({ code: "CLOUD_UNAVAILABLE", message: "The online service is unavailable. Check the clinic workspace." }); }
  });
  return router;
}

export async function cloudHealth(cloudOrigin, request = fetch) {
  try {
    const response = await request(`${cloudOrigin}/api/health`, { redirect: "error", signal: AbortSignal.timeout(2500) });
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) return false;
    const chunks = []; let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 4096) return false;
      chunks.push(chunk);
    }
    const data = JSON.parse(Buffer.concat(chunks));
    return data.status === "ok" && data.service === "e-OPD API";
  } catch { return false; }
}
