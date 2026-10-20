import { randomUUID } from "node:crypto";
import { acquireOfflineQueueClaim } from "../../../src/services/offlineQueueClaimService.js";
import { hashOfflinePayload } from "../../../src/security/offlineReceiptPolicy.js";
import { claimTime, issuedAt, seedOfflineAuthority } from "./offline-authority-fixtures.js";

export async function seedCaptureAuthorities(database, clinic) {
  const secretary = await seedOfflineAuthority(database, clinic);
  const claim = await acquireOfflineQueueClaim(database, secretary.input);
  const doctor = await seedOfflineAuthority(database, clinic, { ownerUserId: clinic.users.DOCTOR.id, grant: {
    roleCode: "DOCTOR", queueSessionId: null, allowedActionKinds: ["diagnosis.draft"],
    scope: { appointmentIds: [clinic.appointment.id] },
  } });
  const staff = await seedOfflineAuthority(database, clinic, { ownerUserId: clinic.users.OPD_STAFF.id, grant: {
    roleCode: "OPD_STAFF", doctorId: null, queueSessionId: null, allowedActionKinds: ["patient.registration"], scope: {},
  } });
  return { secretary, doctor, staff, claim };
}

export function sampleSnapshot(rateRuleId = randomUUID()) {
  return { rateRuleId, rateUpdatedAt: issuedAt.toISOString(), rateAmountCentavos: 75025,
    lineItems: [], subtotalCentavos: 75025, discountCentavos: 5025, amountDueCentavos: 70000 };
}

export function sampleRegistration() {
  return { patient: { firstName: "  Offline Patient  ", lastName: "Test", contactNumber: "09170000000",
    addressLine: "Synthetic address only", dateOfBirth: "1990-01-01" } };
}

export function samplePayloads(clinic, authorities) {
  return {
    "patient.registration": sampleRegistration(),
    "queue.history": {
      localConsultationId: randomUUID(), revision: 1, baseRevision: 0, baseHistoryHash: null,
      claimId: authorities.claim.id, doctorId: clinic.doctor.id, clinicDate: "2026-10-19", patientId: clinic.patient.id,
      appointmentId: clinic.appointment.id, queueEntryId: clinic.entry.id,
      baseAppointmentUpdatedAt: clinic.appointment.updatedAt.toISOString(), baseQueueUpdatedAt: clinic.entry.updatedAt.toISOString(),
      provisionalLabel: null, events: [{ sequence: 1, type: "FINISHED", occurredAt: claimTime.toISOString() }],
    },
    "diagnosis.draft": { doctorId: clinic.doctor.id, appointmentId: clinic.appointment.id,
      baseAppointmentUpdatedAt: clinic.appointment.updatedAt.toISOString(),
      baseDiagnosisHash: hashOfflinePayload(clinic.appointment.diagnosis), diagnosis: "  Synthetic original diagnosis  " },
    "bill.draft": { doctorId: clinic.doctor.id, historyActionId: randomUUID(), appointmentId: null,
      snapshot: sampleSnapshot(clinic.price.id) },
    "cash.capture": { doctorId: clinic.doctor.id, billActionId: randomUUID(), existingPaymentId: null, billRevision: null,
      snapshot: sampleSnapshot(clinic.price.id), amountCollectedCentavos: 70000, method: "CASH",
      collectedAt: claimTime.toISOString(), paperReceiptReference: "PAPER-SYNTHETIC-001" },
  };
}

export function captureInput(authority, kind, payload, overrides = {}) {
  return { userId: authority.input.userId, deviceId: authority.device.id, grantId: authority.grant.id,
    actionId: randomUUID(), kind, formatVersion: 1, capturedAt: claimTime.toISOString(), payload, ...overrides };
}

export async function createSyntheticPatientEffect(tx, clinic) {
  const created = await tx.user.create({ data: {
    email: `${randomUUID()}@offline-canonical.test.invalid`, roleId: clinic.users.PATIENT.roleId,
    accountOrigin: "STAFF_REGISTERED", termsAcceptedAt: issuedAt, termsVersion: "offline-test",
    patient: { create: { firstName: "Applied", lastName: "Patient", contactNumber: "09170000000",
      addressLine: "Synthetic test address", dateOfBirth: new Date("1990-01-01T00:00:00Z") } },
  }, include: { patient: true } });
  return { patientId: created.patient.id };
}
