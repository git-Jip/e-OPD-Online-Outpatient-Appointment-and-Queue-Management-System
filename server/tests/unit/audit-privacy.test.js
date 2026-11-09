import assert from "node:assert/strict";
import test from "node:test";
import { sanitizeAuditValues } from "../../src/security/auditPrivacy.js";
import { auditContext } from "../../src/config/auditContext.js";
import { createAuditExtension } from "../../src/services/auditExtension.js";

test("audit snapshots omit demographics, clinical content, credentials and usable document links", () => {
  const input = {
    previousHospitalDoctor: "Private Doctor", submittedFullName: "Private Patient",
    submittedContactNumber: "09170000000", submittedDateOfBirth: "2000-01-01",
    diagnosis: "Private diagnosis", draft: { remarks: "Private document" },
    passwordHash: "password-hash", sessionId: "usable-session", pairingCode: "123456",
    invitationUrl: "https://example.test/invite?code=usable-code",
    documentUrl: "https://example.test/document?token=usable-token",
    nested: [{ email: "private@example.test", status: "CONFIRMED" }],
    idempotencyKey: "certificate-creation-key", inputHash: "certificate-fingerprint",
    appointmentId: "appointment-id", isExistingHospitalPatient: true,
  };
  const result = sanitizeAuditValues(input);
  for (const field of ["previousHospitalDoctor", "submittedFullName", "submittedContactNumber",
    "submittedDateOfBirth", "diagnosis", "draft", "passwordHash", "sessionId", "pairingCode",
    "invitationUrl", "documentUrl"]) assert.equal(result[field], "[Sensitive content omitted]", field);
  assert.equal(result.nested[0].email, "[Sensitive content omitted]");
  assert.equal(result.nested[0].status, "CONFIRMED");
  assert.equal(result.idempotencyKey, input.idempotencyKey);
  assert.equal(result.inputHash, input.inputHash);
  assert.equal(result.appointmentId, input.appointmentId);
  assert.equal(result.isExistingHospitalPatient, true);
  assert.equal(input.diagnosis, "Private diagnosis");
});

test("direct and bulk audit writes retain request attribution and redact before persistence", async () => {
  let actorLookups = 0;
  const extension = createAuditExtension(async () => {
    actorLookups++;
    return { email: "actor@example.test", role: { code: "DOCTOR" },
      doctor: { firstName: "Doctor", lastName: "One" } };
  }).query.auditTrail;
  const req = { auth: { userId: "actor-id", role: "DOCTOR" }, ip: "127.0.0.1",
    get: () => "a".repeat(600) };
  await auditContext.run({ req, requestId: "request-id", actors: new Map() }, async () => {
    const direct = await extension.create({ args: { data: { actorUserId: "actor-id",
      action: "DOCTOR_PROFILE_UPDATED", entityType: "DOCTOR",
      oldValues: { contactNumber: "09170000000", updatedAt: "before" },
      newValues: { contactNumber: "09170000001", updatedAt: "after" } } }, query: async args => args.data });
    assert.equal(direct.actorRole, "DOCTOR");
    assert.equal(direct.actorLabel, "Doctor One");
    assert.equal(direct.requestId, "request-id");
    assert.equal(direct.ipAddress, "127.0.0.1");
    assert.equal(direct.userAgent.length, 500);
    assert.deepEqual(direct.changedFields, ["contactNumber"]);
    assert.equal(direct.oldValues.contactNumber, "[Sensitive content omitted]");
    assert.equal(direct.newValues.contactNumber, "[Sensitive content omitted]");
    const bulk = await extension.createMany({ args: { skipDuplicates: true, data: [
      { actorUserId: "actor-id", action: "AUTH_ACCESS_DENIED", entityType: "USER", outcome: "DENIED" },
      { actorUserId: null, action: "SYSTEM_EVENT", entityType: "SYSTEM", outcome: "UNKNOWN" },
    ] }, query: async args => args });
    assert.equal(bulk.skipDuplicates, true);
    assert.equal(bulk.data[0].outcome, "DENIED");
    assert.equal(bulk.data[1].outcome, "UNKNOWN");
    assert.equal(bulk.data[1].actorRole, null);
    assert.equal(actorLookups, 1);
  });
});

test("system and webhook events can persist without a signed-in actor", async () => {
  const extension = createAuditExtension(async () => assert.fail("system events have no actor to look up")).query.auditTrail;
  const result = await extension.create({ args: { data: { action: "PAYMENT_QR_STATUS_UPDATED", entityType: "PAYMENT" } },
    query: async args => args.data });
  assert.equal(result.actorRole, null);
  assert.equal(result.actorLabel, null);
  assert.equal(result.outcome, "SUCCESS");
});
