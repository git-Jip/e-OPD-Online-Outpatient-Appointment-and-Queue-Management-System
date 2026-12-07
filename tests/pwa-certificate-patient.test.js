import assert from "node:assert/strict";
import { test } from "node:test";
import { ingestResponse } from "../client/src/services/pwaOffline/projections.js";
import { projectCertificate, readCertificate } from "../client/src/services/pwaOffline/certificates.js";
import { certificateAge } from "../shared/certificatePatient.js";

test("offline certificate patient details retain address and birth date for the local working copy", () => {
  const account = {
    user: { role: "DOCTOR" }, grant: { doctorId: "doctor" },
    doctors: [{ id: "doctor", name: "Ana Reyes", licenseNumber: "TEST-001", specialization: "Internal Medicine" }],
    certificatePatients: { patients: [{ id: "patient", name: "Test Patient", dateOfBirth: "2000-11-15", hasOnlineAccount: true, visits: [] }] },
  };
  ingestResponse(account, { url: "/doctor/patients" }, { patients: [{ id: "patient", name: "Test Patient", addressLine: "10 Sample Street", city: "Balayan", province: "Batangas", postalCode: "4213" }] });
  const patient = readCertificate(account, { url: "/doctor/certificates/patients" }).patients[0];
  assert.equal(patient.patientAddress, "10 Sample Street, Balayan, Batangas, 4213");
  const action = { id: crypto.randomUUID(), localIds: {}, createdAt: "2026-11-14T01:00:00.000Z" };
  const result = projectCertificate(account, { url: "/doctor/certificates", data: {
    patientId: "patient", purpose: "Medical certificate", deliveryMethod: "ONLINE", idempotencyKey: crypto.randomUUID(),
  } }, "certificateCreate", action);
  const editor = account.entities.editors[result.data.certificateId];
  assert.equal(editor.context.patientAddress, patient.patientAddress);
  assert.equal(editor.context.dateOfBirth, "2000-11-15");
  assert.equal(certificateAge(editor.context.dateOfBirth, editor.draft.issueDate), 25);
  account.entities.patients.patient.addressLine = "Changed after preparation";
  assert.equal(editor.context.patientAddress, "10 Sample Street, Balayan, Batangas, 4213");
});

test("older offline patient lists work without inventing an address or age", () => {
  const account = { certificatePatients: { doctor: { name: "Ana Reyes", licenseNumber: "TEST-001", specialization: "Internal Medicine" },
    patients: [{ id: "patient", name: "Test Patient", hasOnlineAccount: true, visits: [] }] } };
  const patient = readCertificate(account, { url: "/doctor/certificates/patients" }).patients[0];
  assert.equal(patient.patientAddress ?? "", "");
  assert.equal(certificateAge(patient.dateOfBirth, "2026-11-14"), null);
});

test("offline certificate records exclude removed issued copies from the list and count", () => {
  const account = { user: { role: "DOCTOR" } };
  const config = { url: "/doctor/certificates", params: { status: "ISSUED" } };
  const record = { id: "visible", status: "ISSUED", createdAt: "2026-11-14T01:00:00Z", patient: { name: "Test Patient" } };
  ingestResponse(account, config, { certificates: [record, { ...record, id: "removed", archivedAt: "2026-11-14T02:00:00Z" }] });
  const result = readCertificate(account, config);
  assert.deepEqual(result.certificates, [record]);
  assert.equal(result.counts.ISSUED, 1);
});

test("cached patient requests cannot bypass payment or turn automatic proof into a doctor certificate", () => {
  for (const [certificateKind, status] of [["PROOF_OF_VISIT", "VERIFIED"], ["PROOF_OF_VISIT", "UNPAID"],
    ["DOCTOR_CERTIFICATE", "UNPAID"], ["DOCTOR_CERTIFICATE", "PENDING_VERIFICATION"]]) {
    const account = { user: { role: "DOCTOR" }, grant: { doctorId: "doctor" } };
    ingestResponse(account, { url: "/doctor/medical-requests" }, { requests: [{ id: "request", requestType: "MEDICAL_CERTIFICATE",
      certificateKind, requiresPaymentFirst: true, status: "PENDING", payment: { status } }] });
    assert.throws(() => projectCertificate(account, { url: "/doctor/certificates/from-request/request", data: {} }, "certificateFromRequest",
      { id: crypto.randomUUID(), localIds: {}, createdAt: "2026-12-07T01:00:00Z" }), /verify.*payment/);
    assert.equal(Object.keys(account.entities.certificates).length, 0);
  }
});
