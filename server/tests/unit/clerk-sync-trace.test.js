import assert from "node:assert/strict";
import {
  beginClerkSyncTrace,
  markClerkSyncStage,
  safeClerkSyncFailure,
} from "../../src/security/clerkSyncTrace.js";
import { errorHandler } from "../../src/middleware/errorHandler.js";

process.env.DATABASE_URL ??= "postgresql://local:local@127.0.0.1:5432/eopd";
process.env.JWT_SECRET ??= "local-test-only-secret-with-at-least-thirty-two-characters";
process.env.NODE_ENV ??= "test";
const { createClerkSync } = await import("../../src/controllers/authController.js");

const req = { method: "POST", path: "/api/auth/clerk/sync" };
const headers = {};
let nextCalled = false;
beginClerkSyncTrace(
  req,
  { set: (name, value) => { headers[name] = value; } },
  () => { nextCalled = true; },
);
assert.equal(nextCalled, true);
assert.match(headers["X-Request-ID"], /^[0-9a-f-]{36}$/);
assert.equal(req.clerkSyncTrace.stage, "middleware");

for (const stage of [
  "clerk-user",
  "account-lookup",
  "account-transaction",
  "response",
]) {
  markClerkSyncStage(req, stage);
  assert.equal(req.clerkSyncTrace.stage, stage);
}
markClerkSyncStage(req, "private-token-value");
assert.equal(req.clerkSyncTrace.stage, "response");

const prismaError = Object.assign(new Error("secret connection URL"), {
  name: "PrismaClientInitializationError",
  code: "P1001",
});
markClerkSyncStage(req, "account-lookup");
const prismaRecord = safeClerkSyncFailure(req.clerkSyncTrace, prismaError);
assert.equal(prismaRecord.requestId, headers["X-Request-ID"]);
assert.equal(prismaRecord.stage, "account-lookup");
assert.equal(prismaRecord.errorClass, "PrismaClientInitializationError");
assert.equal(prismaRecord.errorCode, "P1001");
assert.ok(prismaRecord.elapsedMs >= 0);
assert.equal(JSON.stringify(prismaRecord).includes("secret"), false);

const databaseAuthError = Object.assign(new Error("private database URL"), {
  name: "PrismaClientInitializationError",
  code: "28P01",
});
const databaseAuthRecord = safeClerkSyncFailure(req.clerkSyncTrace, databaseAuthError);
assert.equal(databaseAuthRecord.errorCode, "28P01");
assert.equal(databaseAuthRecord.databaseCode, "28P01");
assert.equal(JSON.stringify(databaseAuthRecord).includes("private"), false);

const wrappedDatabaseError = Object.assign(new Error("private database URL"), {
  name: "PrismaClientKnownRequestError",
  code: "P2010",
  meta: {
    driverAdapterError: { cause: { originalCode: "28P01" } },
  },
});
const wrappedDatabaseRecord = safeClerkSyncFailure(req.clerkSyncTrace, wrappedDatabaseError);
assert.equal(wrappedDatabaseRecord.errorCode, "P2010");
assert.equal(wrappedDatabaseRecord.databaseCode, "28P01");

const unsafeError = Object.assign(new Error("private email and bearer token"), {
  name: "SomePrivateError",
  code: "TOKEN",
  status: 503,
  meta: { driverAdapterError: { cause: { originalCode: "TOKEN" } } },
});
const logged = [];
const originalConsoleError = console.error;
const res = {
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
};
try {
  console.error = (...args) => logged.push(args);
  errorHandler(unsafeError, req, res, () => {});
} finally {
  console.error = originalConsoleError;
}
assert.equal(res.statusCode, 500);
assert.equal(res.body.message, "An unexpected error occurred.");
assert.equal(logged.length, 1);
assert.equal(typeof logged[0][0], "string");
assert.equal(logged[0][0].includes("private"), false);
assert.equal(logged[0][0].includes("bearer"), false);
assert.equal(JSON.parse(logged[0][0]).errorCode, "UNCLASSIFIED");
assert.equal(JSON.parse(logged[0][0]).databaseCode, null);
assert.equal(JSON.parse(logged[0][0]).dependencyStatus, 503);
assert.equal(JSON.parse(logged[0][0]).httpStatus, 500);
const unsafeStatus = { valueOf: () => 500, toJSON: () => "private status" };
assert.equal(
  JSON.stringify(safeClerkSyncFailure(req.clerkSyncTrace, unsafeError, unsafeStatus))
    .includes("private status"),
  false,
);

function tracedRequest() {
  const request = {
    method: "POST",
    path: "/api/auth/clerk/sync",
    headers: { authorization: "Bearer local-test-token" },
    body: { mode: "sign-in" },
  };
  const response = {
    set: () => {},
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  beginClerkSyncTrace(request, response, () => {});
  return { request, response };
}

const clerkUser = { id: "fictional-clerk", totpEnabled: true };
const localUser = { id: "fictional-local", role: "DOCTOR" };
const baseDependencies = {
  clerkConfigured: true,
  getClerkAuth: () => ({
    isAuthenticated: true,
    userId: clerkUser.id,
    sessionId: "fictional-session",
    factorVerificationAge: [0, 0],
  }),
  getClerkUser: async () => clerkUser,
  syncUser: async () => ({ user: localUser, redirectPath: "/doctor" }),
  applicationMfaEnabled: () => false,
};

for (const [stage, overrides] of [
  ["clerk-user", {
    getClerkUser: async () => { throw new Error("Clerk unavailable"); },
  }],
  ["account-lookup", {
    syncUser: async (_user, options) => {
      options.onStage("account-lookup");
      throw prismaError;
    },
  }],
  ["account-transaction", {
    syncUser: async (_user, options) => {
      options.onStage("account-transaction");
      throw prismaError;
    },
  }],
]) {
  const { request, response } = tracedRequest();
  const handler = createClerkSync({ ...baseDependencies, ...overrides });
  let failure;
  await assert.rejects(handler(request, response), (error) => {
    failure = error;
    return true;
  });
  assert.equal(request.clerkSyncTrace.stage, stage);
  assert.equal(response.body, undefined);
  const failureLogs = [];
  try {
    console.error = (...args) => failureLogs.push(args);
    errorHandler(failure, request, response, () => {});
  } finally {
    console.error = originalConsoleError;
  }
  assert.equal(response.statusCode, 500);
  assert.equal(response.body.message, "An unexpected error occurred.");
  assert.equal(failureLogs.length, 1);
  const failureRecord = JSON.parse(failureLogs[0][0]);
  assert.equal(failureRecord.requestId, request.clerkSyncTrace.id);
  assert.equal(failureRecord.stage, stage);
  assert.equal(failureLogs[0][0].includes(failure.message), false);
}

const { request: successRequest, response: successResponse } = tracedRequest();
await createClerkSync(baseDependencies)(successRequest, successResponse);
assert.equal(successRequest.clerkSyncTrace.stage, "response");
assert.equal(successResponse.body.user.id, localUser.id);
assert.equal(successResponse.body.user.role, "DOCTOR");
assert.deepEqual(successResponse.body.user.mfa, {
  required: true,
  enrolled: true,
  sessionVerified: true,
  accessBlocked: false,
});

const { request: unavailableRequest, response: unavailableResponse } = tracedRequest();
let unavailableError;
await assert.rejects(
  createClerkSync({ ...baseDependencies, clerkConfigured: false })(
    unavailableRequest,
    unavailableResponse,
  ),
  (error) => {
    unavailableError = error;
    return error.statusCode === 503;
  },
);
assert.equal(unavailableRequest.clerkSyncTrace.stage, "session");
const unavailableLogs = [];
try {
  console.error = (...args) => unavailableLogs.push(args);
  errorHandler(unavailableError, unavailableRequest, unavailableResponse, () => {});
} finally {
  console.error = originalConsoleError;
}
assert.equal(unavailableResponse.statusCode, 503);
assert.equal(unavailableLogs.length, 1);
assert.equal(JSON.parse(unavailableLogs[0][0]).requestId, unavailableRequest.clerkSyncTrace.id);

const otherReq = { method: "GET", path: "/api/health" };
beginClerkSyncTrace(otherReq, { set: () => {} }, () => {});
assert.equal(otherReq.clerkSyncTrace, undefined);

console.log("Clerk sync trace unit checks passed.");
