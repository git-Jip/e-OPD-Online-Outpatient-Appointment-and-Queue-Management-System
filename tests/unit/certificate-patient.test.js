import assert from "node:assert/strict";
import { test } from "node:test";
import { certificateAge, certificatePatientAddress, predefinedCertificateIntroduction, predefinedCertificateRequest } from "../../shared/certificatePatient.js";
import { certificateDraftError, createCertificateDraft } from "../../client/src/components/medical/medicalCertificateUtils.js";

test("manual recipient demographics survive reopening and are validated", () => {
  const saved = { template: "PATIENT_SCOPE_V1", recipientDateOfBirth: "2000-11-15", recipientAddress: "10 Sample Street, Balayan", issueDate: "2026-11-14" };
  const draft = createCertificateDraft(saved, { preserveIssueDate: true });
  assert.equal(draft.recipientDateOfBirth, saved.recipientDateOfBirth);
  assert.equal(draft.recipientAddress, saved.recipientAddress);
  assert.equal(certificateAge(draft.recipientDateOfBirth, draft.issueDate), 25);
  assert.equal(certificateDraftError(draft, { requireStatement: false }), "");
  for (const recipientDateOfBirth of ["2000-02-30", "2026-11-15", "invalid"]) {
    assert.equal(certificateDraftError({ ...draft, recipientDateOfBirth }, { requireStatement: false }),
      "Enter a valid birthdate on or before the issue date.");
  }
  assert.equal(certificateDraftError({ ...draft, recipientDateOfBirth: "" }, { requireStatement: false }), "");
  assert.equal(certificateDraftError({ ...draft, recipientAddress: "a".repeat(501) }, { requireStatement: false }), "Address must be 500 characters or fewer.");
  assert.equal(certificateDraftError({ ...draft, recipientAddress: "a".repeat(500) }, { requireStatement: false }), "");
  assert.equal(certificateDraftError({ ...draft, recipientAddress: "" }, { requireStatement: false }), "");
  assert.equal(Object.hasOwn(createCertificateDraft(null), "recipientDateOfBirth"), false);
  assert.equal(Object.hasOwn(createCertificateDraft(null), "recipientAddress"), false);
});

test("certificate age uses the full birth date at issuance", () => {
  assert.equal(certificateAge("2000-11-15", "2026-11-14"), 25);
  assert.equal(certificateAge("2000-11-15", "2026-11-15"), 26);
  assert.equal(certificateAge("2000-11-15", "2026-11-16"), 26);
  assert.equal(certificateAge("2026-11-14", "2026-11-14"), 0);
  assert.equal(certificateAge("2024-02-29", "2025-02-28"), 0);
  assert.equal(certificateAge("2024-02-29", "2025-03-01"), 1);
  assert.equal(certificateAge("1995-03-12", "2020-03-11"), 24, "Historical issuance must not use today's age");
  for (const [birth, issued] of [["", "2026-11-14"], ["2000-02-30", "2026-11-14"], ["2000-01-01", ""], ["2026-11-15", "2026-11-14"]]) {
    assert.equal(certificateAge(birth, issued), null);
  }
});

test("certificate address comes from recorded fields or a cached certificate patient", () => {
  const patient = { addressLine: "  10 Sample  Street  ", city: "Balayan", province: "Batangas", postalCode: "4213" };
  assert.equal(certificatePatientAddress(patient), "10 Sample Street, Balayan, Batangas, 4213");
  assert.equal(patient.addressLine, "  10 Sample  Street  ");
  assert.equal(certificatePatientAddress({ patientAddress: "Balayan, Batangas" }), "Balayan, Batangas");
  assert.equal(certificatePatientAddress(null), "");
});

test("predefined wording shares age, address and recorded examination date without inventing missing information", () => {
  const context = { patientName: "Ana Cruz", dateOfBirth: "2000-11-15", issueDate: "2026-11-14", patientAddress: "Balayan, Batangas", consultationDate: "2026-11-12" };
  const text = predefinedCertificateIntroduction(context);
  assert.match(text, /Ana Cruz, 25 years old, presently residing at Balayan, Batangas/u);
  assert.match(text, /examined at Balayan Bayview Hospital & Medical Center on November 12, 2026/u);
  const missing = predefinedCertificateIntroduction({ patientName: "Manual Recipient", issueDate: "2026-11-14" });
  assert.match(missing, /age not recorded, address not recorded/u);
  assert.match(missing, /Examination date: Not recorded/u);
  assert.doesNotMatch(missing, /0 years|November 14|operated|confined/u);
});

test("the request clause preserves a saved purpose and the reference form's exclusion", () => {
  assert.equal(predefinedCertificateRequest({ patientName: "Ana Cruz", purpose: "Employment" }),
    "This is issued upon the request of Ana Cruz for Employment, except for medico-legal purposes.");
  assert.match(predefinedCertificateRequest({ patientName: "Ana Cruz", purpose: "Medical certificate" }), /for whatever purpose it may serve best, except for medico-legal purposes/u);
});
