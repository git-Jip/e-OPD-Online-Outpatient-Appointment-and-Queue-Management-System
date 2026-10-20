import { createHash, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";

export const issuedAt = new Date("2026-10-19T00:00:00.000Z");
export const claimTime = new Date("2026-10-19T01:00:00.000Z");
export const expiresAt = new Date("2026-10-19T09:00:00.000Z");

export async function snapshotOfflineOnlineData(sql) {
  const snapshot = {};
  for (const table of ["User", "Role", "PatientProfile", "DoctorProfile", "DoctorSecretaryProfile",
    "QueueSession", "QueueEntry", "Appointment", "Payment", "DoctorServicePriceRule", "UserMfaFactor", "UserMfaSession"]) {
    snapshot[table] = (await sql.query(`SELECT jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text) AS rows FROM "${table}" t`)).rows[0].rows;
  }
  return snapshot;
}

export async function seedOfflineClinic(database) {
  const users = {};
  for (const code of ["DOCTOR", "DOCTOR_SECRETARY", "PATIENT", "OPD_STAFF"]) {
    const role = await database.role.upsert({ where: { code }, update: {}, create: { code, name: code } });
    users[code] = await database.user.create({ data: {
      email: `${randomUUID()}@offline.test.invalid`, roleId: role.id,
      termsAcceptedAt: issuedAt, termsVersion: "offline-test",
    } });
  }
  const doctor = await database.doctor.create({ data: {
    userId: users.DOCTOR.id, firstName: "Test", lastName: "Doctor", specialization: "Test",
    contactNumber: randomUUID().slice(0, 20), licenseNumber: randomUUID(),
  } });
  const secretary = users.DOCTOR_SECRETARY;
  const profile = await database.doctorSecretary.create({ data: {
    userId: secretary.id, assignedDoctorId: doctor.id, employeeNumber: randomUUID(),
    firstName: "Test", lastName: "Secretary", contactNumber: randomUUID().slice(0, 20),
  } });
  const secretary2 = await database.user.create({ data: {
    roleId: secretary.roleId, email: `${randomUUID()}@offline.test.invalid`,
    termsAcceptedAt: issuedAt, termsVersion: "offline-test", doctorSecretary: { create: {
      assignedDoctorId: doctor.id, employeeNumber: randomUUID(), firstName: "Second",
      lastName: "Secretary", contactNumber: randomUUID().slice(0, 20),
    } },
  } });
  const patient = await database.patient.create({ data: {
    userId: users.PATIENT.id, firstName: "Test", lastName: "Patient", contactNumber: "09170000000",
    addressLine: "Synthetic test address", dateOfBirth: new Date("1990-01-01T00:00:00Z"),
  } });
  const queue = await database.queueSession.create({ data: {
    doctorId: doctor.id, queueDate: new Date("2026-10-19T00:00:00Z"),
    openedById: secretary.id, currentlyServingNumber: 7, lastIssuedNumber: 7,
  } });
  const appointment = await database.appointment.create({ data: {
    doctorId: doctor.id, patientId: patient.id, appointmentDate: queue.queueDate,
    startTime: "08:00", endTime: "08:30", source: "WALK_IN", status: "IN_CONSULTATION",
    bookedById: secretary.id, diagnosis: "Synthetic retained diagnosis",
  } });
  const entry = await database.queue.create({ data: {
    queueSessionId: queue.id, patientId: patient.id, appointmentId: appointment.id,
    queueNumber: 7, status: "SERVING", createdById: secretary.id,
  } });
  const price = await database.doctorServicePriceRule.create({ data: {
    doctorId: doctor.id, code: "TEST", name: "Synthetic consultation", amount: "750.25",
    createdById: users.DOCTOR.id, updatedById: users.DOCTOR.id,
  } });
  const payment = await database.paymentRecord.create({ data: {
    appointmentId: appointment.id, doctorServicePriceRuleId: price.id,
    subtotal: "750.25", totalDiscount: "50.25", amountDue: "700.00", amountPaid: "700.00",
    method: "CASH", status: "VERIFIED", recordedById: secretary.id, verifiedById: secretary.id,
    isPosted: true, billRevision: 2, paidAt: issuedAt, verifiedAt: issuedAt,
  } });
  await database.userMfaFactor.create({ data: {
    userId: secretary.id, secretEnvelope: "synthetic-encrypted-mfa-fixture", confirmedAt: issuedAt,
  } });
  await database.userMfaSession.create({ data: {
    userId: secretary.id, clerkSessionId: "sess_synthetic_offline_test", factorVersion: 1,
    verifiedAt: issuedAt, expiresAt,
  } });
  return { users, doctor, secretary, secretary2, profile, patient, queue, appointment, entry, price, payment };
}

export async function seedOfflineAuthority(database, clinic, overrides = {}) {
  const ownerUserId = overrides.ownerUserId ?? clinic.secretary.id;
  const device = await database.offlineDevice.create({ data: {
    installationId: randomUUID(), ownerUserId, publicKeyId: randomUUID(), createdAt: issuedAt,
    publicKey: generateKeyPairSync("ec", { namedCurve: "prime256v1" }).publicKey.export({ format: "jwk" }),
  } });
  const recovery = await database.offlineVaultRecoveryEnvelope.create({ data: {
    deviceId: device.id, ownerUserId, vaultId: randomUUID(), recoveryKeyId: "synthetic-recovery-v1",
    encryptedKeyEnvelope: randomBytes(128).toString("base64"),
    createdAt: issuedAt,
  } });
  const grant = await database.offlineAccessGrant.create({ data: {
    preparationId: randomUUID(), deviceId: device.id, ownerUserId,
    recoveryEnvelopeId: recovery.id, vaultId: recovery.vaultId,
    roleCode: "DOCTOR_SECRETARY", doctorId: clinic.doctor.id, queueSessionId: clinic.queue.id,
    clinicDate: clinic.queue.queueDate, allowedActionKinds: ["queue.history", "bill.draft", "cash.capture"],
    scope: { queueSessionId: clinic.queue.id }, manifestHash: createHash("sha256").update(device.id).digest("hex"),
    signingKeyId: "synthetic-signing-v1", issuedAt, activatedAt: issuedAt, expiresAt,
    ...overrides.grant,
  } });
  return { device, recovery, grant, input: {
    userId: ownerUserId, deviceId: device.id, grantId: grant.id, queueSessionId: clinic.queue.id, now: claimTime,
  } };
}
