import assert from "node:assert/strict";
import test from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:1/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";

const { authenticate } = await import("../../src/middleware/auth.js");
const { doctorRouter } = await import("../../src/routes/doctorRoutes.js");

function authorize(path, role) {
  const route = doctorRouter.stack.find((layer) => layer.route?.path === path && layer.route.methods.get);
  assert.ok(route, `GET ${path} must exist`);
  let allowed = false;
  route.route.stack[0].handle({ auth: { role } }, {}, () => { allowed = true; });
  assert.equal(allowed, true, `${role} must reach ${path}`);
}

test("daily and monthly doctor availability allow patients, staff, and secretaries", () => {
  assert.equal(doctorRouter.stack[0].handle, authenticate, "Availability must retain authenticated session access");
  for (const path of ["/:id/availability", "/:id/monthly-availability"]) {
    for (const role of ["PATIENT", "OPD_STAFF", "DOCTOR_SECRETARY"]) {
      authorize(path, role);
    }
  }
});

test("availability retains its role restrictions and the doctor directory remains patient-only", () => {
  for (const path of ["/:id/availability", "/:id/monthly-availability"]) {
    for (const role of ["DOCTOR", "ADMIN"]) {
      assert.throws(() => authorize(path, role), (error) => error.statusCode === 403);
    }
  }
  authorize("/", "PATIENT");
  for (const role of ["OPD_STAFF", "DOCTOR_SECRETARY", "DOCTOR", "ADMIN"]) {
    assert.throws(() => authorize("/", role), (error) => error.statusCode === 403);
  }
});
