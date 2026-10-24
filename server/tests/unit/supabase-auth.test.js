import assert from "node:assert/strict";
import { test } from "node:test";
import { updatePatientProfileSchema } from "../../src/common/validators/patientSchemas.js";
import { rememberAuthSession } from "../../src/security/supabaseIdentity.js";

const sessionId = "3a1c62e5-b451-4d74-95d2-f1a5c0699b15";
const userId = "53a18b97-d7cb-4e91-aa77-1371846749fa";
const identity = { sessionId, expiresAt: new Date(Date.now() + 3600000) };

test("a revoked or differently owned Supabase session cannot be reopened", async () => {
  let writes = 0;
  const database = {
    userAuthSession: {
      async updateMany(query) {
        assert.deepEqual(query.where, { id: sessionId, userId, revokedAt: null });
        return { count: 0 };
      },
      async create() { writes += 1; throw { code: "P2002" }; },
    },
  };
  await assert.rejects(rememberAuthSession(identity, userId, database),
    /session is invalid or expired/i);
  assert.equal(writes, 1);
});

test("a still-active session refreshes without clearing revocation", async () => {
  let created = false;
  const database = {
    userAuthSession: {
      async updateMany(query) {
        assert.equal(query.where.revokedAt, null);
        assert.equal(query.data.expiresAt, identity.expiresAt);
        assert.equal(Object.hasOwn(query.data, "revokedAt"), false);
        return { count: 1 };
      },
      async create() { created = true; },
    },
  };
  await rememberAuthSession(identity, userId, database);
  assert.equal(created, false);
});

const profile = {
  firstName: "Maria", middleName: "Cruz", lastName: "Santos",
  contactNumber: "09171234567", addressLine: "Main Street",
  dateOfBirth: "1990-01-01",
};

test("patient identity validation refuses numeric names, suffixes, and invalid contact lengths", () => {
  assert.equal(updatePatientProfileSchema.safeParse(profile).success, true);
  for (const field of ["firstName", "middleName", "lastName", "suffix"]) {
    assert.equal(updatePatientProfileSchema.safeParse({ ...profile, [field]: "Ana2" }).success,
      false, field);
  }
  for (const contactNumber of ["0917123456", "091712345678", "+639171234567"]) {
    assert.equal(updatePatientProfileSchema.safeParse({ ...profile, contactNumber }).success,
      false, contactNumber);
  }
});
