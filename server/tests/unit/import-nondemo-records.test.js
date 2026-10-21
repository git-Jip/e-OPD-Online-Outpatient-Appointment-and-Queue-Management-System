import assert from "node:assert/strict";
import test from "node:test";
import { prepareImportedRow } from "../../scripts/lib/importNonDemoRecords.js";

const context = {
  sourceRoleCodes: new Map([["local-role", "DOCTOR_SECRETARY"]]),
  roleIds: new Map([["DOCTOR_SECRETARY", "production-role"]]),
  documentPaths: new Map([["MedicalRequest:request-id", "supabase://private/medical-requests/request-id/file.pdf"]]),
};

test("import clears development credentials and maps roles without changing the source", () => {
  const source = { id: "user-id", roleId: "local-role", firebaseUid: "clerk:dev-id",
    passwordHash: "legacy-hash", emailVerifiedAt: new Date(), lastLoginAt: new Date(),
    isDemo: false, status: "ACTIVE" };
  const imported = prepareImportedRow("User", source, context);
  assert.equal(imported.roleId, "production-role");
  assert.equal(imported.firebaseUid, null);
  assert.equal(imported.passwordHash, null);
  assert.equal(imported.emailVerifiedAt, null);
  assert.equal(imported.lastLoginAt, null);
  assert.equal(imported.status, "ACTIVE");
  assert.equal(source.firebaseUid, "clerk:dev-id");
  assert.equal(prepareImportedRow("User", { ...source, isDemo: true }, context).status, "INACTIVE");
});

test("documents require a verified private storage destination", () => {
  const source = { id: "request-id", documentStoragePath: "C:\\clinic\\request.pdf" };
  assert.equal(prepareImportedRow("MedicalRequest", source, context).documentStoragePath,
    "supabase://private/medical-requests/request-id/file.pdf");
  assert.equal(source.documentStoragePath, "C:\\clinic\\request.pdf");
  assert.throws(() => prepareImportedRow("MedicalRequest", { ...source, id: "unknown" }, context),
    /no verified storage object/);
});

test("offline evidence is staged through database provenance guards", () => {
  const claim = { releasedAt: new Date(), releaseReason: "EXPIRED", supersedesClaimId: "older-claim" };
  const stagedClaim = prepareImportedRow("OfflineQueueClaim", claim, context);
  assert.equal(stagedClaim.releasedAt, null);
  assert.equal(stagedClaim.releaseReason, null);
  assert.equal(stagedClaim.supersedesClaimId, "older-claim");
  assert.equal(claim.releaseReason, "EXPIRED");
  const receipt = { state: "NEEDS_REVIEW", reasonCode: "CONFLICT", canonicalPatientId: "patient-id" };
  const stagedReceipt = prepareImportedRow("OfflineActionReceipt", receipt, context);
  assert.equal(stagedReceipt.state, "RECEIVED");
  assert.equal(stagedReceipt.reasonCode, null);
  assert.equal(stagedReceipt.canonicalPatientId, null);
  assert.equal(receipt.state, "NEEDS_REVIEW");
});
