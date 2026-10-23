import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { accessFixture } from "./support/lan-access-fixtures.js";
import { insert } from "./support/lan-fixtures.js";
import { resolveWriterScopes } from "../../src/clinic-outage/writerSelectors.js";

test("writer selectors reserve exact doctor/day and parent scopes, shared selected patients and OLD/NEW schedule windows", async () => {
  const db = await createCloudTestDatabase();
  try {
    await db.client.query(await readFile(new URL("../../prisma/migrations/20261021180000_lan_domain_fences/migration.sql", import.meta.url), "utf8"));
    const f = await accessFixture(db), initial = await db.prisma.lanClinicScope.findUnique({ where: { id: f.scopeId } });
    const day = initial.clinicDate.toISOString().slice(0, 10), nextDay = new Date(+initial.clinicDate + 86400000).toISOString().slice(0, 10);
    const userId = randomUUID(), doctorId = randomUUID(), otherScope = randomUUID(), nextScope = randomUUID(), sharedPatient = randomUUID(), patientUser = randomUUID();
    const at = new Date();
    for (const id of [userId, patientUser]) await insert(db.client, "User", { id, roleId: f.ids.role, email: `${id}@synthetic.test`,
      termsAcceptedAt: at, termsVersion: "test", updatedAt: at });
    await insert(db.client, "DoctorProfile", { id: doctorId, userId, firstName: "Other", lastName: "Doctor", contactNumber: "09170009001",
      licenseNumber: randomUUID(), specialization: "Synthetic", updatedAt: at });
    await insert(db.client, "PatientProfile", { id: sharedPatient, userId: patientUser, firstName: "Selected", lastName: "Only",
      contactNumber: "09170009002", addressLine: "Synthetic", dateOfBirth: "1990-01-01", updatedAt: at });
    const secretaryRole = randomUUID(), secretaryUser = randomUUID();
    await insert(db.client, "Role", { id: secretaryRole, code: "DOCTOR_SECRETARY", name: "Synthetic secretary", updatedAt: at });
    await insert(db.client, "User", { id: secretaryUser, roleId: secretaryRole, email: `${secretaryUser}@synthetic.test`,
      termsAcceptedAt: at, termsVersion: "test", updatedAt: at });
    await insert(db.client, "DoctorSecretaryProfile", { id: randomUUID(), userId: secretaryUser, assignedDoctorId: f.ids.doctor,
      employeeNumber: randomUUID(), firstName: "Synthetic", lastName: "Secretary", contactNumber: "09170009003", updatedAt: at });
    await db.client.query('UPDATE "Appointment" SET "appointmentDate"=$1 WHERE id=$2', [day, f.ids.appointment]);
    await db.client.query('UPDATE "QueueSession" SET "queueDate"=$1 WHERE id=$2', [day, f.ids.session]);
    const secondVisit = randomUUID();
    await insert(db.client, "Appointment", { id: secondVisit, patientId: f.ids.patient, doctorId: f.ids.doctor, appointmentDate: nextDay,
      startTime: "09:00", endTime: "09:15", source: "WALK_IN", bookedById: f.ids.user, updatedAt: at });
    await insert(db.client, "LanClinicScope", { id: nextScope, doctorId: f.ids.doctor, clinicDate: nextDay, serverId: f.serverId });
    await insert(db.client, "LanClinicScope", { id: otherScope, doctorId, clinicDate: day, serverId: f.serverId });
    for (const [scopeId, ownerId] of [[f.scopeId, f.ids.user], [otherScope, userId]]) {
      const grant = randomUUID(), prepared = new Date(`${day}T02:00:00Z`);
      await insert(db.client, "LanPreparation", { id: grant, scopeId, serverId: f.serverId, epoch: "1", userId: ownerId, deviceId: randomUUID(),
        roleCode: "DOCTOR", manifestHash: "a".repeat(64), checkpoint: "0", preparedAt: prepared, expiresAt: new Date(+prepared + 3600000) });
      await insert(db.client, "LanPreparedSnapshot", { preparationId: grant, checkpoint: "0", manifest: { payload: { selectedPatientIds: [sharedPatient] } },
        encryptedPayload: Buffer.alloc(29), keyId: "synthetic-unused-key" });
    }
    const priority = randomUUID(), medical = randomUUID(), checkout = randomUUID(), archive = randomUUID(), schedule = randomUUID(), absence = randomUUID(), rate = randomUUID(), pairing = randomUUID();
    await insert(db.client, "PatientAccountPairing", { id: pairing, codeHash: "b".repeat(64), targetPatientId: f.ids.patient,
      claimantUserId: patientUser, initiatedByUserId: f.ids.user, expiresAt: new Date(+at + 60000) });
    await insert(db.client, "PriorityRequest", { id: priority, patientId: f.ids.patient, queueEntryId: f.ids.queue, category: "SENIOR_CITIZEN" });
    await insert(db.client, "MedicalRequest", { id: medical, patientId: f.ids.patient, appointmentId: f.ids.appointment,
      requestType: "MEDICAL_CERTIFICATE", purpose: "Synthetic", updatedAt: at });
    await insert(db.client, "PaymentCheckoutSession", { id: checkout, paymentId: f.ids.payment, updatedAt: at });
    await insert(db.client, "ArchiveRecord", { id: archive, entityType: "PATIENT", entityId: f.ids.patient, snapshot: {}, archivedById: f.ids.user });
    const weekday = value => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" }).format(new Date(value)).toUpperCase();
    await insert(db.client, "DoctorSchedule", { id: schedule, doctorId: f.ids.doctor, dayOfWeek: weekday(day), startTime: "08:00", endTime: "17:00",
      effectiveFrom: day, effectiveUntil: nextDay, createdById: f.ids.user, updatedAt: at });
    await insert(db.client, "ScheduleException", { id: absence, doctorId: f.ids.doctor, exceptionDate: day, type: "UNAVAILABLE", createdById: f.ids.user });
    await insert(db.client, "DoctorServicePriceRule", { id: rate, doctorId: f.ids.doctor, code: "OPD_CONSULTATION", amount: "100", name: "Synthetic",
      createdById: f.ids.user, updatedById: f.ids.user, updatedAt: at });
    for (const scopeId of [f.scopeId, nextScope, otherScope]) await insert(db.client, "LanScopeFence", { scopeId, serverId: f.serverId, epoch: "1" });
    const expectScopes = async (selector, args, expected) => assert.deepEqual(await resolveWriterScopes(db.prisma, selector, args), [...expected].sort(), selector);
    for (const [selector, id] of [["appointment:1", f.ids.appointment], ["queue:1", f.ids.queue], ["session:1", f.ids.session],
      ["priority:1", priority], ["payment:1", f.ids.payment], ["medical:1", medical], ["checkout:1", checkout], ["absence:1", absence]]) {
      await expectScopes(selector, [null, id], [f.scopeId]);
    }
    await expectScopes("payment:0", [f.ids.payment], [f.scopeId]);
    await expectScopes("patient:1", [null, f.ids.patient], [f.scopeId, nextScope]);
    await expectScopes("patient:1", [null, sharedPatient], [f.scopeId, otherScope]);
    await expectScopes("contextUser:0", [{ actorUserId: patientUser }], [f.scopeId, otherScope]);
    await expectScopes("user:1", [null, patientUser], [f.scopeId, otherScope]);
    await expectScopes("mfa:0", [{ userId: f.ids.user }], [f.scopeId, nextScope]);
    await expectScopes("actorDoctor:0", [f.ids.user], [f.scopeId, nextScope]);
    await expectScopes("actorDoctor:0", [secretaryUser], [f.scopeId, nextScope]);
    await expectScopes("actorDoctor:0", [{ actorUserId: secretaryUser }], [f.scopeId, nextScope]);
    await expectScopes("actorDay:0:1:date", [secretaryUser, { date: day }], [f.scopeId]);
    for (const field of ["date", "appointmentDate", "exceptionDate"]) await expectScopes(`actorDay:0:1:${field}`, [f.ids.user, { [field]: day }], [f.scopeId]);
    await expectScopes("booking:1", [null, { doctorId, appointmentDate: day }], [otherScope]);
    await expectScopes("booking:1", [null, { doctorId, appointmentDate: day, existingPatientId: f.ids.patient }], [f.scopeId, nextScope, otherScope]);
    await expectScopes("actorDay:0:1:appointmentDate", [secretaryUser, { appointmentDate: day, existingPatientId: sharedPatient }], [f.scopeId, otherScope]);
    await expectScopes("walkIn:0", [{ doctorId, input: { appointmentDate: day, existingPatientId: sharedPatient } }], [f.scopeId, otherScope]);
    await expectScopes("role:1", [null, "DOCTOR"], [f.scopeId, nextScope, otherScope]);
    await expectScopes("rate:1", [null, rate], [f.scopeId, nextScope]);
    await expectScopes("archive:1", [null, archive], [f.scopeId, nextScope]);
    await expectScopes("schedule:1:2", [null, schedule, { dayOfWeek: weekday(nextDay), effectiveFrom: nextDay, effectiveUntil: null }], [f.scopeId, nextScope]);
    await expectScopes("actorSchedule:0:1", [secretaryUser, { dayOfWeek: weekday(nextDay), effectiveFrom: nextDay, effectiveUntil: null }], [nextScope]);
    await expectScopes("actorSchedule:0:1", [secretaryUser, { dayOfWeek: weekday(nextDay), effectiveFrom: day, effectiveUntil: day }], []);
    await expectScopes("pairing:1", [null, pairing], [f.scopeId, nextScope, otherScope]);
    await expectScopes("clerk:0", [{ id: `test_${f.ids.user}` }], [f.scopeId, nextScope]);
    const patientEmail = `${patientUser}@SYNTHETIC.TEST`;
    await expectScopes("clerk:0", [{ primaryEmailAddress: { emailAddress: patientEmail, verification: { status: "verified" } } }], [f.scopeId, otherScope]);
    await expectScopes("clerk:0", [{ primaryEmailAddress: { emailAddress: patientEmail, verification: { status: "unverified" } } }], []);
    await expectScopes("all", [], [f.scopeId, nextScope, otherScope]);
    await expectScopes("appointment:1", [null, randomUUID()], []);
    await expectScopes("booking:1", [null, { doctorId, appointmentDate: nextDay }], []);
    await assert.rejects(resolveWriterScopes(db.prisma, "unrecognized", []), /Unknown writer selector/);
    // No admission is manufactured by resolution; raw mutation remains fenced.
    await assert.rejects(db.client.query('UPDATE "PatientProfile" SET "firstName"=\'Must remain blocked\' WHERE id=$1', [sharedPatient]), /CLINIC_SCOPE_PAUSED/);
    assert.equal((await db.prisma.patient.findUnique({ where: { id: sharedPatient } })).firstName, "Selected");
  } finally { await db.close(); }
});
