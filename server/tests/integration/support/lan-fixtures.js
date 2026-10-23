import { randomUUID } from "node:crypto";

export const insert = async (client, table, values) => {
  if (!/^[A-Za-z]+$/.test(table) || Object.keys(values).some((key) => !/^[A-Za-z]+$/.test(key))) {
    throw new Error("Fixture identifiers must be known simple names.");
  }
  const keys = Object.keys(values);
  await client.query(`INSERT INTO "${table}" (${keys.map((key) => `"${key}"`).join(",")})
    VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(values));
};

export async function legacyFixture(client) {
  const now = new Date("2026-10-21T02:00:00Z");
  const ids = Object.fromEntries(["role", "user", "patientUser", "doctor", "patient", "session", "appointment", "queue", "payment", "device"]
    .map((key) => [key, randomUUID()]));
  await insert(client, "Role", { id: ids.role, code: "DOCTOR", name: "Fixture doctor", updatedAt: now });
  for (const id of [ids.user, ids.patientUser]) await insert(client, "User", {
    id, roleId: ids.role, email: `${id}@eopd.test`, termsAcceptedAt: now, termsVersion: "test", updatedAt: now,
  });
  await insert(client, "DoctorProfile", { id: ids.doctor, userId: ids.user, firstName: "Test", lastName: "Doctor",
    contactNumber: "09170000001", licenseNumber: "SYNTHETIC", specialization: "Test", updatedAt: now });
  await insert(client, "PatientProfile", { id: ids.patient, userId: ids.patientUser, firstName: "Test", lastName: "Patient",
    contactNumber: "09170000002", addressLine: "Synthetic address", dateOfBirth: "1990-01-01", updatedAt: now });
  await insert(client, "QueueSession", { id: ids.session, doctorId: ids.doctor, queueDate: "2026-10-21", openedById: ids.user, updatedAt: now });
  await insert(client, "Appointment", { id: ids.appointment, patientId: ids.patient, doctorId: ids.doctor,
    appointmentDate: "2026-10-21", startTime: "09:00", endTime: "09:15", source: "WALK_IN", bookedById: ids.user, updatedAt: now });
  await insert(client, "QueueEntry", { id: ids.queue, queueSessionId: ids.session, appointmentId: ids.appointment,
    patientId: ids.patient, queueNumber: 1, createdById: ids.user, updatedAt: now });
  await insert(client, "Payment", { id: ids.payment, appointmentId: ids.appointment, subtotal: "100.00", amountDue: "100.00", method: "CASH", updatedAt: now });
  await insert(client, "OfflineDevice", { id: ids.device, installationId: randomUUID(), ownerUserId: ids.user,
    publicKeyId: "legacy-fixture", publicKey: { kty: "EC" } });
  return ids;
}

export async function oldEvidence(client) {
  const result = {};
  for (const table of ["User", "PatientProfile", "DoctorProfile", "QueueSession", "Appointment", "QueueEntry", "Payment", "OfflineDevice"]) {
    result[table] = (await client.query(`SELECT to_jsonb(t) AS value FROM "${table}" t ORDER BY id`)).rows;
  }
  return result;
}
