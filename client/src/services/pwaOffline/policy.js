const personnelRoles = new Set(["OPD_STAFF", "DOCTOR_SECRETARY", "DOCTOR"]);
const queueSessionStatusPath = /^\/doctor\/queue-sessions\/([^/]+)\/status$/;
const readRoutes = [
  /^\/staff\/(profile|doctors|patients|appointments|visit-monitor\/(queues|dates)|payments|reports)$/,
  /^\/staff\/doctors\/[^/]+\/concerns$/,
  /^\/doctor\/(profile|profile\/signature|profile\/picture|schedules|unavailability|appointments|patients|walk-in-patients|medical-requests|payments|payments\/history|price-rules|managed-price-rules|managed-concerns|priority-requests|certificates|certificates\/patients)$/,
  /^\/doctor\/appointments\/[^/]+\/patient$/,
  /^\/doctor\/certificates\/[^/]+$/,
  /^\/doctors(?:\/[^/]+\/(?:availability|monthly-availability))?$/,
  /^\/doctors\/[^/]+\/picture$/,
  /^\/doctor-specializations(?:\/[^/]+\/sub-specializations)?$/,
  /^\/notifications$/,
];

export function roleOf(user) { return typeof user?.role === "string" ? user.role : user?.role?.code; }
export function isOfflinePersonnel(user) { return personnelRoles.has(roleOf(user)); }

export function requestPath(config) {
  let path = String(typeof config === "string" ? config : config?.url ?? "");
  if (/^https?:/i.test(path)) {
    // A caller cannot turn an external URL into a local operational request.
    const base = config?.baseURL;
    if (!base || new URL(path).origin !== new URL(base, globalThis.location?.origin ?? "http://localhost").origin) return "";
    path = new URL(path).pathname;
  }
  path = path.split("?")[0].replace(/^\/api(?=\/)/, "");
  return path.replace(/\/$/, "");
}

export function requestParams(config) {
  const query = new URLSearchParams(String(config?.url ?? "").split("?")[1] ?? "");
  for (const [key, value] of Object.entries(config?.params ?? {})) {
    if (value !== undefined && value !== null && value !== "") query.set(key, String(value));
  }
  return Object.fromEntries([...query.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

export function responseKey(config) {
  return `${requestPath(config)}?${new URLSearchParams(requestParams(config))}`;
}

export function canCacheRequest(config, user) {
  if (!isOfflinePersonnel(user) || (config?.method ?? "get").toLowerCase() !== "get" || config?.responseType === "blob") return false;
  const path = requestPath(config);
  const role = roleOf(user);
  if (path.startsWith("/staff/") && role !== "OPD_STAFF") return false;
  if (path.startsWith("/doctor/") && role === "OPD_STAFF") return false;
  if (path === "/doctor/managed-concerns" && role !== "DOCTOR_SECRETARY") return false;
  return readRoutes.some(route => route.test(path));
}

export function getQueueSessionUpdate(config, user, data) {
  if ((config?.method ?? "get").toLowerCase() !== "patch" || roleOf(user) !== "DOCTOR_SECRETARY") return null;
  const sessionId = requestPath(config).match(queueSessionStatusPath)?.[1];
  const session = data?.session;
  return sessionId && session?.id === sessionId && ["OPEN", "PAUSED", "CLOSED"].includes(session.status) ? session : null;
}

export function commandKind(config, user) {
  const method = (config.method ?? "get").toLowerCase();
  const path = requestPath(config);
  const role = roleOf(user);
  const body = config.data ?? {};
  if (method === "post" && path === "/staff/walk-ins" && role === "OPD_STAFF") return "walkIn";
  if (method === "post" && path === "/staff/reports" && role === "OPD_STAFF") return "report";
  if (method === "post" && path === "/doctor/walk-ins" && role === "DOCTOR_SECRETARY" && body.existingPatientId) return "walkIn";
  if (role === "DOCTOR_SECRETARY") {
    if (method === "post" && path === "/doctor/managed-concerns") return "concernCreate";
    if (method === "put" && /^\/doctor\/managed-concerns\/[^/]+$/.test(path)) return "concernUpdate";
    if (method === "delete" && /^\/doctor\/managed-concerns\/[^/]+$/.test(path)) return "concernRemove";
    if (method === "patch" && /^\/doctor\/queues\/[^/]+\/status$/.test(path) && ["CALLED", "SERVING", "COMPLETED", "SKIPPED", "CANCELLED"].includes(body.status)) return "queue";
    if (method === "patch" && queueSessionStatusPath.test(path) && ["OPEN", "PAUSED"].includes(body.status)) return "session";
    if (method === "post" && /^\/doctor\/appointments\/[^/]+\/call$/.test(path)) return "call";
    if (method === "patch" && /^\/doctor\/appointments\/[^/]+\/cancel$/.test(path)) return "cancel";
    if (method === "post" && path === "/doctor/priority-requests") return "priorityCreate";
    if (method === "patch" && /^\/doctor\/priority-requests\/[^/]+\/verify$/.test(path)) return "priority";
    if (method === "post" && /^\/doctor\/(appointments|medical-requests)\/[^/]+\/payment$/.test(path) && body.method === "CASH") return "payment";
    if (method === "patch" && /^\/doctor\/payments\/[^/]+\/verify$/.test(path)) return "paymentVerify";
  }
  if (role === "DOCTOR") {
    if (method === "post" && /^\/doctor\/appointments\/[^/]+\/offline-completion$/.test(path)) return "offlineCompletion";
    if (method === "patch" && /^\/doctor\/appointments\/[^/]+\/cancel$/.test(path)) return "cancel";
    if (method === "patch" && /^\/doctor\/appointments\/[^/]+\/diagnosis$/.test(path)) return "diagnosis";
    if (method === "put" && path === "/doctor/profile/signature") return "signature";
    if (method === "post" && path === "/doctor/certificates") return "certificateCreate";
    if (method === "post" && /^\/doctor\/certificates\/from-request\/[^/]+$/.test(path)) return "certificateFromRequest";
    if (method === "put" && /^\/doctor\/certificates\/[^/]+$/.test(path)) return "certificateSave";
    if (method === "delete" && /^\/doctor\/certificates\/[^/]+$/.test(path)) return "certificateDelete";
    if (method === "post" && /^\/doctor\/certificates\/[^/]+\/finalize$/.test(path)) return "certificateFinish";
  }
  return null;
}

export function commandEntity(config, kind) {
  const path = requestPath(config);
  const id = path.split("/")[3];
  const entityKind = { concernUpdate: "concern", concernRemove: "concern", queue: "queue", session: "queueSession", call: "appointment", cancel: "appointment", diagnosis: "appointment", offlineCompletion: "appointment", priority: "priorityRequest", paymentVerify: "payment", certificateSave: "certificate", certificateDelete: "certificate", certificateFinish: "certificate" }[kind];
  if (kind === "payment") return { kind: path.includes("medical-requests") ? "medicalRequest" : "appointment", id };
  return entityKind ? { kind: entityKind, id } : null;
}

export function offlineError(message, code = "EOPD_OFFLINE_UNAVAILABLE", status = 409, details) {
  const error = new Error(message);
  error.code = code;
  error.response = { status, data: { message, ...(details ? { details } : {}) } };
  return error;
}
