import assert from "node:assert/strict";
import test from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-32-characters";

const { authenticate, requireReverification } = await import("../../src/middleware/auth.js");
const { staffRouter } = await import("../../src/routes/staffRoutes.js");

test("record-link decisions keep staff authentication and permission without a second password prompt", () => {
  assert.ok(staffRouter.stack.some((layer) => layer.handle === authenticate));
  for (const path of ["/record-claims/:id/approve", "/record-claims/:id/reject"]) {
    const route = staffRouter.stack.find((layer) =>
      layer.route?.path === path && layer.route.methods.post);
    assert.ok(route, `${path} route exists`);
    const handlers = route.route.stack.map((layer) => layer.handle);
    assert.equal(handlers.length, 2, `${path} keeps permission check and action handler`);
    assert.ok(!handlers.includes(requireReverification), `${path} skips extra Clerk prompt`);
  }
  const profileRoute = staffRouter.stack.find((layer) =>
    layer.route?.path === "/profile" && layer.route.methods.put);
  assert.ok(profileRoute.route.stack.some((layer) => layer.handle === requireReverification));
});
