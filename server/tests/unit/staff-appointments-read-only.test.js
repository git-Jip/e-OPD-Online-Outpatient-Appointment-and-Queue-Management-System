import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import express from "express";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";

const { prisma } = await import("../../src/config/prisma.js");
const { authenticate } = await import("../../src/middleware/auth.js");
const { errorHandler } = await import("../../src/middleware/errorHandler.js");
const { staffRouter } = await import("../../src/routes/staffRoutes.js");

test("staff appointment changes are denied before any appointment, queue, audit, or notification access", async (t) => {
  const middleware = staffRouter.stack.filter((layer) => !layer.route).map((layer) => layer.handle);
  assert.equal(middleware[0], authenticate, "The router must retain session authentication");
  const readRoute = staffRouter.stack.find((layer) => layer.route?.path === "/appointments" && layer.route.methods.get);
  assert.ok(readRoute, "Appointment viewing must remain available");
  assert.ok(staffRouter.stack.some((layer) => layer.route?.path === "/walk-ins" && layer.route.methods.post));
  const patchRoute = staffRouter.stack.find((layer) => layer.route?.path === "/appointments/:id" && layer.route.methods.patch);
  assert.ok(patchRoute, "Old clients must receive an explicit denial");

  const blockedAccesses = [];
  for (const [model, method] of [
    [prisma.oPDStaff, "findUnique"], [prisma.appointment, "findMany"],
    [prisma.appointment, "updateMany"], [prisma, "$transaction"],
    [prisma.queue, "update"], [prisma.notification, "create"], [prisma.auditTrail, "create"],
  ]) {
    const original = model[method];
    model[method] = async () => { blockedAccesses.push(method); throw new Error("Unexpected database access"); };
    t.after(() => { model[method] = original; });
  }
  const originalPermissionLookup = prisma.rolePermission.findFirst;
  prisma.rolePermission.findFirst = async () => ({ roleId: "staff-role" });
  t.after(() => { prisma.rolePermission.findFirst = originalPermissionLookup; });

  const app = express();
  app.use(express.json());
  // Supply only an authenticated identity; use the router's real role and permission gates.
  app.use((req, _res, next) => { req.auth = { userId: "staff-user", role: req.get("x-test-role") ?? "OPD_STAFF" }; next(); });
  app.use(...middleware.slice(1));
  app.patch("/staff/appointments/:id", ...patchRoute.route.stack.map((layer) => layer.handle));
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}/staff/appointments/11111111-1111-4111-8111-111111111111`;
  for (const status of ["CANCELLED", "CHECKED_IN", "CONFIRMED", "IN_QUEUE", "IN_CONSULTATION", "COMPLETED"]) {
    const response = await fetch(url, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, cancellationReason: "Old client request" }),
    });
    assert.equal(response.status, 403, status);
    assert.equal((await response.json()).message, "OPD staff can only view appointments.");
  }
  for (const role of ["PATIENT", "DOCTOR", "DOCTOR_SECRETARY", "ADMIN"]) {
    const response = await fetch(url, { method: "PATCH", headers: { "x-test-role": role } });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).message, "You do not have permission to access this page.");
  }
  assert.deepEqual(blockedAccesses, []);
});
