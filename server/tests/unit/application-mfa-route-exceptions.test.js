import assert from "node:assert/strict";
import test from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-32-characters";

const { authenticate, requireProfileReverification, requireReverification } = await import("../../src/middleware/auth.js");
const { doctorModuleRouter } = await import("../../src/routes/doctorModuleRoutes.js");
const { patientRouter } = await import("../../src/routes/patientRoutes.js");
const { staffRouter } = await import("../../src/routes/staffRoutes.js");

function handlers(router, method, path) {
  assert.ok(router.stack.some((layer) => layer.handle === authenticate),
    "role router must retain the authenticated identity and session MFA gate");
  const route = router.stack.find((layer) =>
    layer.route?.path === path && layer.route.methods[method]);
  assert.ok(route, `${method.toUpperCase()} ${path} route must exist`);
  return route.route.stack.map((layer) => layer.handle);
}

test("named no-extra-prompt actions keep the role MFA gate but skip action step-up", () => {
  for (const [router, method, path] of [
    [patientRouter, "post", "/appointments"],
    [patientRouter, "get", "/medical-requests/:id/document"],
    [doctorModuleRouter, "get", "/priority-requests/:id/document"],
    [doctorModuleRouter, "post", "/medical-requests/:id/document"],
    [doctorModuleRouter, "patch", "/medical-requests/:id/release"],
    [doctorModuleRouter, "post", "/appointments/:id/payment"],
    [doctorModuleRouter, "post", "/medical-requests/:id/payment"],
    [doctorModuleRouter, "patch", "/payments/:id/verify"],
    [doctorModuleRouter, "post", "/payments/:id/qr"],
    [doctorModuleRouter, "post", "/patients/:id/archive"],
    [doctorModuleRouter, "post", "/patients/:id/restore"],
    [staffRouter, "post", "/patients/:id/archive"],
    [staffRouter, "post", "/patients/:id/restore"],
    [patientRouter, "post", "/payments/:id/paymongo-checkout"],
    [patientRouter, "patch", "/payments/:id/pay"],
    [patientRouter, "post", "/account-pairings/bind"],
    [staffRouter, "post", "/patients/:id/account-pairings"],
    [staffRouter, "post", "/account-pairings/:id/complete"],
    [staffRouter, "post", "/patients/:id/pending-record-claims/:claimId/refuse"],
  ]) {
    assert.ok(!handlers(router, method, path).includes(requireReverification),
      `${method.toUpperCase()} ${path} must not add an extra action prompt`);
  }
});

test("personnel profile routes retain authenticated session assurance", () => {
  for (const router of [doctorModuleRouter, staffRouter]) {
    const profileHandlers = handlers(router, "put", "/profile");
    assert.ok(profileHandlers.includes(requireProfileReverification),
      "Personnel profile changes must retain the current session assurance guard");
    assert.ok(!profileHandlers.includes(requireReverification),
      "Routine personnel profile editing must not request a fresh sign-in");
  }
});

test("other sensitive actions retain their session assurance guard", () => {
  for (const [router, method, path] of [
    [doctorModuleRouter, "delete", "/medical-requests/:id/document"],
    [patientRouter, "put", "/profile"],
  ]) {
    assert.ok(handlers(router, method, path).includes(requireReverification),
      `${method.toUpperCase()} ${path} must retain authenticated session assurance`);
  }
});

test("medical document upload still rejects non-doctor roles before file handling", () => {
  const [authorizeDoctor] = handlers(doctorModuleRouter, "post", "/medical-requests/:id/document");
  let allowed = false;
  authorizeDoctor({ auth: { role: "DOCTOR" } }, {}, () => { allowed = true; });
  assert.equal(allowed, true);
  for (const role of ["DOCTOR_SECRETARY", "PATIENT", "OPD_STAFF", "ADMIN"]) {
    assert.throws(() => authorizeDoctor({ auth: { role } }, {}, () => {
      assert.fail("a non-doctor must not reach document upload");
    }), (error) => error.statusCode === 403);
  }
});
