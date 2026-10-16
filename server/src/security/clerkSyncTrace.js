import { randomUUID } from "node:crypto";

const stages = new Set([
  "middleware",
  "session",
  "clerk-user",
  "input",
  "account-lookup",
  "account-create",
  "account-transaction",
  "account-serialize",
  "mfa",
  "response",
]);

const errorNames = new Set([
  "Error",
  "TypeError",
  "AggregateError",
  "AppError",
  "ClerkAPIResponseError",
  "PrismaClientInitializationError",
  "PrismaClientKnownRequestError",
  "PrismaClientUnknownRequestError",
]);

const networkCodes = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENETUNREACH",
  "ETIMEDOUT",
]);
const databaseCodes = new Set(["28P01"]);

export function beginClerkSyncTrace(req, res, next) {
  if (req.method === "POST" && req.path === "/api/auth/clerk/sync") {
    req.clerkSyncTrace = {
      id: randomUUID(),
      startedAt: performance.now(),
      stage: "middleware",
    };
    res.set("X-Request-ID", req.clerkSyncTrace.id);
  }

  next();
}

export function markClerkSyncStage(req, stage) {
  if (req.clerkSyncTrace && stages.has(stage)) {
    req.clerkSyncTrace.stage = stage;
  }
}

export function safeClerkSyncFailure(trace, error, httpStatus = 500) {
  const code = error?.code;
  const name = error?.name;
  const dependencyStatus = error?.status;
  const originalCode = error?.meta?.driverAdapterError?.cause?.originalCode;
  const databaseCode = databaseCodes.has(code)
    ? code
    : databaseCodes.has(originalCode)
      ? originalCode
      : null;

  return {
    event: "clerk_sync_failure",
    requestId: trace.id,
    httpStatus:
      Number.isInteger(httpStatus) && httpStatus >= 500 && httpStatus <= 599
        ? httpStatus
        : 500,
    stage: stages.has(trace.stage) ? trace.stage : "unknown",
    elapsedMs: Math.max(0, Math.round(performance.now() - trace.startedAt)),
    errorClass: errorNames.has(name) ? name : "UnknownError",
    errorCode:
      (typeof code === "string" && /^P\d{4}$/.test(code)) ||
      networkCodes.has(code) ||
      databaseCodes.has(code)
        ? code
        : (databaseCode ?? "UNCLASSIFIED"),
    databaseCode,
    dependencyStatus:
      Number.isInteger(dependencyStatus) &&
      dependencyStatus >= 400 &&
      dependencyStatus <= 599
        ? dependencyStatus
        : null,
  };
}
