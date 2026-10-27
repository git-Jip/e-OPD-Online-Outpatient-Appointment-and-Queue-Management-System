import assert from "node:assert/strict";
import { mock, test } from "node:test";

// Exercise the real bootstrap script and reservation helper with all database,
// identity, and interactive-input boundaries replaced. Never create live users.
const state = {};
const questionValues = () => ["Test", "", "Administrator", "", "09171234567", " employee-001 ", "", "bootstrap@example.test"];
mock.module("node:readline/promises", { namedExports: { createInterface: () => ({
  question: async () => state.answers.shift(), close() { state.closed = true; },
}) } });
mock.module(new URL("../../src/config/env.js", import.meta.url), { namedExports: {
  supabaseAuthEnv: { isAdminConfigured: true }, env: { CLIENT_URL: "http://localhost:5173" },
} });
mock.module(new URL("../../src/services/roleService.js", import.meta.url), { namedExports: { ensureSystemRoles: async () => {} } });
mock.module(new URL("../../src/security/supabaseIdentity.js", import.meta.url), { namedExports: {
  identityClient: { users: { getUserList: async () => {
    state.identityCalls += 1;
    return { data: [{ id: "test-identity", emailAddresses: [{ emailAddress: "bootstrap@example.test", verification: { status: "verified" } }] }] };
  } } },
} });
mock.module(new URL("../../src/config/prisma.js", import.meta.url), { namedExports: { prisma: {
  role: { findUniqueOrThrow: async () => ({ id: "admin-role" }) },
  $transaction: async (action) => action({
    $queryRaw: async (sql) => {
      if (sql.join("").includes("pg_advisory_xact_lock")) { state.locked = true; return []; }
      assert.equal(state.locked, true, "Reserve before checking existing identifiers");
      return state.duplicate ? [{ userId: "another-user" }] : [];
    },
    user: { create: async ({ data }) => {
      state.creates += 1;
      if (state.uniqueConflict) throw { code: "P2002", meta: { target: ["employeeNumber"] } };
      state.createdData = data;
      return { id: "bootstrap-user" };
    } },
  }),
  user: { update: async () => ({ id: "bootstrap-user" }), delete: async () => { state.deletes += 1; } },
  auditTrail: { create: async () => { state.auditCalls += 1; } },
  $disconnect: async () => { state.disconnected = true; },
} } });

test("administrator bootstrap reserves the same cross-role employee number before identity side effects", async (t) => {
  const errors = [];
  t.mock.method(console, "log", () => {});
  t.mock.method(console, "error", (message) => errors.push(message));
  const previousExitCode = process.exitCode;
  try {
    for (const scenario of ["duplicate", "unique", "constraint-race"]) {
      Object.assign(state, { answers: questionValues(), duplicate: scenario === "duplicate", uniqueConflict: scenario === "constraint-race",
        identityCalls: 0, creates: 0, deletes: 0, auditCalls: 0, locked: false, closed: false, disconnected: false });
      errors.length = 0;
      process.exitCode = 0;
      await import(new URL(`../../scripts/create-admin.js?employee-test=${scenario}`, import.meta.url));
      assert.equal(state.closed, true);
      assert.equal(state.disconnected, true);
      if (scenario === "unique") {
        assert.equal(process.exitCode, 0);
        assert.equal(state.createdData.administrator.create.employeeNumber, "EMPLOYEE-001");
        assert.equal(state.identityCalls, 1);
        assert.equal(state.auditCalls, 1);
        assert.deepEqual(errors, []);
      } else {
        assert.equal(process.exitCode, 1);
        assert.equal(state.identityCalls, 0, "Rejected employee numbers must not access or invite Supabase identities");
        assert.equal(state.auditCalls, 0);
        assert.equal(state.deletes, 0);
        assert.equal(state.creates, scenario === "duplicate" ? 0 : 1);
        assert.deepEqual(errors, ["employeeNumber: This employee number is already in use. Enter a different employee number."]);
      }
    }
  } finally { process.exitCode = previousExitCode; }
});
