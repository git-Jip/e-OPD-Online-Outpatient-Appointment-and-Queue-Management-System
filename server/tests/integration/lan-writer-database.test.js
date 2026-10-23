import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { accessFixture } from "./support/lan-access-fixtures.js";
import { insert } from "./support/lan-fixtures.js";
import { createCloudAuthority } from "../../src/clinic-outage/authority.js";
import { bindIntent, signedControl } from "../../src/clinic-outage/authorityProtocol.js";
import { writerBarrier } from "../../src/clinic-outage/barrier.js";

async function fixture() {
  const db = await createCloudTestDatabase();
  try {
    const f = await accessFixture(db), rate = randomUUID(), discount = randomUUID(), priority = randomUUID(), schedule = randomUUID(), absence = randomUUID();
    await insert(db.client, "DoctorServicePriceRule", { id: rate, doctorId: f.ids.doctor, code: "OPD_TEST", name: "Synthetic rate", amount: 100,
      createdById: f.ids.user, updatedById: f.ids.user, updatedAt: new Date() });
    await insert(db.client, "DiscountRule", { id: discount, code: "TEST", name: "Synthetic discount", valueType: "FIXED_AMOUNT", value: 1, createdById: f.ids.user, updatedAt: new Date() });
    await insert(db.client, "PriorityRequest", { id: priority, patientId: f.ids.patient, queueEntryId: f.ids.queue, category: "SENIOR_CITIZEN" });
    await insert(db.client, "DoctorSchedule", { id: schedule, doctorId: f.ids.doctor, dayOfWeek: "WEDNESDAY", startTime: "09:00", endTime: "12:00", effectiveFrom: "2026-01-01", createdById: f.ids.user, updatedAt: new Date() });
    await insert(db.client, "ScheduleException", { id: absence, doctorId: f.ids.doctor, exceptionDate: "2026-10-21", type: "UNAVAILABLE", createdById: f.ids.user });
    // A future doctor/date remains usable while this day's scope is fenced.
    const scope = await db.prisma.lanClinicScope.update({ where: { id: f.scopeId }, data: { state: "CLOUD" } });
    // Access fixture uses today's real clinic day. Align synthetic visits only before activation.
    const day = scope.clinicDate.toISOString().slice(0, 10);
    await db.client.query('UPDATE "Appointment" SET "appointmentDate"=$1 WHERE id=$2', [day, f.ids.appointment]);
    await db.client.query('UPDATE "QueueSession" SET "queueDate"=$1 WHERE id=$2', [day, f.ids.session]);
    await db.client.query('UPDATE "ScheduleException" SET "exceptionDate"=$1 WHERE id=$2', [day, absence]);
    await db.client.query('UPDATE "DoctorSchedule" SET "dayOfWeek"=upper(trim(to_char($1::date,\'DAY\')))::"DayOfWeek" WHERE id=$2', [day, schedule]);
    await db.client.query(await readFile(new URL("../../prisma/migrations/20261021180000_lan_domain_fences/migration.sql", import.meta.url), "utf8"));
    await db.prisma.lanScopeFence.create({ data: { scopeId: f.scopeId, serverId: f.serverId, epoch: 1n } });
    const buildSnapshot = async () => { throw new Error("No grants selected in this fixture."); };
    const authority = createCloudAuthority({ database: db.prisma, signer: f.signer, buildSnapshot, globalGuard: writerBarrier });
    const admit = async () => {
      const intentId = randomUUID(); await authority.reserve([{ scopeId: f.scopeId, intentId }], "a".repeat(64));
      const intent = await authority.intentMessage(intentId);
      await authority.acknowledge(intentId, signedControl({ ...bindIntent(intent.payload), kind: "BLOCKED_ACK", issuer: f.serverId, audience: "eopd-cloud" }, f.appliance, Date.now()));
      return intentId;
    };
    return { db, f, day, rate, discount, priority, schedule, absence, authority, admit };
  } catch (error) { await db.close(); throw error; }
}

test("old and direct writers cannot bypass domain fences; unrelated dates and login metadata remain usable", async () => {
  const x = await fixture(), { db, f } = x;
  try {
    const updates = [
      ['Appointment', '"diagnosis"=\'unadmitted\'', f.ids.appointment], ['QueueEntry', '"status"=\'CALLED\'', f.ids.queue],
      ['QueueSession', '"status"=\'PAUSED\'', f.ids.session], ['PatientProfile', '"firstName"=\'unadmitted\'', f.ids.patient],
      ['DoctorProfile', '"isAcceptingAppointments"=false', f.ids.doctor], ['User', 'status=\'SUSPENDED\'', f.ids.patientUser],
      ['Role', '"isActive"=false', f.ids.role], ['DoctorServicePriceRule', 'amount=200', x.rate],
      ['DiscountRule', 'value=2', x.discount], ['PriorityRequest', 'status=\'APPROVED\'', x.priority],
      ['DoctorSchedule', '"maxPatients"=2', x.schedule], ['ScheduleException', 'reason=\'unadmitted\'', x.absence],
      ['Payment', '"amountPaid"=100', f.ids.payment],
    ];
    for (const [table, set, id] of updates) await assert.rejects(db.client.query(`UPDATE "${table}" SET ${set} WHERE id=$1`, [id]), /CLINIC_SCOPE_PAUSED/, table);
    await assert.rejects(db.client.query('DELETE FROM "RolePermission" WHERE "roleId"=$1', [f.ids.role]), /CLINIC_SCOPE_PAUSED/);
    await assert.rejects(insert(db.client, "PaymentLineItem", { id: randomUUID(), paymentId: f.ids.payment, label: "unadmitted", amount: 1 }), /CLINIC_SCOPE_PAUSED/);
    await assert.rejects(insert(db.client, "ArchiveRecord", { id: randomUUID(), entityType: "PATIENT", entityId: f.ids.patient, snapshot: {}, archivedById: f.ids.user }), /CLINIC_SCOPE_PAUSED/);
    await assert.rejects(db.client.query('TRUNCATE "PaymentLineItem"'), /CLINIC_SCOPE_PAUSED/);
    await db.client.query('UPDATE "User" SET "lastLoginAt"=now(),"updatedAt"=now() WHERE id=$1', [f.ids.user]);
    const otherId = randomUUID();
    await db.prisma.appointment.create({ data: { id: otherId, patientId: f.ids.patient, doctorId: f.ids.doctor,
      appointmentDate: new Date("2030-01-01T00:00:00Z"), startTime: "09:00", endTime: "09:15", source: "WALK_IN", bookedById: f.ids.user } });
    await db.prisma.appointment.update({ where: { id: otherId }, data: { diagnosis: "unrelated future date" } });
    await assert.rejects(db.prisma.appointment.update({ where: { id: otherId }, data: { appointmentDate: new Date(`${x.day}T00:00:00Z`) } }), /CLINIC_SCOPE_PAUSED/);
    for (const state of ["LOCAL", "RECONCILING", "HANDOVER", "PAUSED"]) {
      await db.prisma.lanClinicScope.update({ where: { id: f.scopeId }, data: { state } });
      await assert.rejects(x.authority.reserve([{ scopeId: f.scopeId, intentId: randomUUID() }], "a".repeat(64)));
      await assert.rejects(db.prisma.paymentRecord.update({ where: { id: f.ids.payment }, data: { amountPaid: 100 } }), /CLINIC_SCOPE_PAUSED/);
    }
  } finally { await db.close(); }
});

test("exact admitted transaction writes facts and checkpoints atomically; dirty writes cannot be labeled aborted", async () => {
  const x = await fixture(), { db, f } = x;
  try {
    const intentId = await x.admit();
    await assert.rejects(db.prisma.$transaction(async tx => {
      await x.authority.claim(tx, [intentId]);
      await tx.patient.update({ where: { id: f.ids.patient }, data: { firstName: "must rollback" } });
      await tx.lanCloudCheckpoint.create({ data: { scopeId: f.scopeId, serverId: f.serverId, epoch: 1n, intentId, payloadHash: "a".repeat(64), previousSequence: 0n, sequence: 0n, committed: false } });
      await tx.lanWriteIntent.update({ where: { id: intentId }, data: { state: "ABORTED", terminalAt: new Date() } });
    }, { isolationLevel: "RepeatableRead" }));
    assert.equal((await db.prisma.patient.findUnique({ where: { id: f.ids.patient } })).firstName, "Test");
    await db.prisma.$transaction(async tx => {
      await x.authority.claim(tx, [intentId]);
      await tx.patient.update({ where: { id: f.ids.patient }, data: { firstName: "Synthetic committed" } });
      await tx.paymentRecord.update({ where: { id: f.ids.payment }, data: { amountPaid: 100 } });
      await x.authority.complete(tx, [intentId]);
    }, { isolationLevel: "RepeatableRead" });
    const intent = await db.prisma.lanWriteIntent.findUnique({ where: { id: intentId } });
    assert.equal(intent.hasDomainWrites, true); assert.equal(intent.state, "COMMITTED");
    assert.equal((await db.prisma.lanClinicScope.findUnique({ where: { id: f.scopeId } })).checkpoint, 1n);
    assert.equal((await db.prisma.paymentRecord.findUnique({ where: { id: f.ids.payment } })).amountPaid.toString(), "100");
  } finally { await db.close(); }
});

test("shared selected patients require every affected scope; expired preparations never release protection", async () => {
  const x = await fixture(), { db, f } = x;
  try {
    const scopeId = randomUUID(), patientId = randomUUID(), userId = randomUUID(), grantId = randomUUID();
    await db.prisma.user.create({ data: { id: userId, email: `${userId}@eopd.test`, roleId: f.ids.role, termsAcceptedAt: new Date(), termsVersion: "test" } });
    await db.prisma.patient.create({ data: { id: patientId, userId, firstName: "Selected without visit", lastName: "Synthetic",
      contactNumber: "09170000003", addressLine: "Test", dateOfBirth: new Date("1990-01-01Z") } });
    await db.prisma.lanClinicScope.create({ data: { id: scopeId, doctorId: f.ids.doctor, serverId: f.serverId, clinicDate: new Date("2030-01-01Z"), state: "CLOUD" } });
    await db.prisma.lanScopeFence.create({ data: { scopeId, serverId: f.serverId, epoch: 1n } });
    // Immutable prepared selection is load-bearing even without today's appointment.
    const preparedAt = new Date(`${x.day}T00:00:00+08:00`);
    await db.prisma.lanPreparation.create({ data: { id: grantId, scopeId: f.scopeId, serverId: f.serverId, epoch: 1n, checkpoint: 0n,
      userId: f.ids.user, deviceId: randomUUID(), roleCode: "DOCTOR", manifestHash: "a".repeat(64), preparedAt, expiresAt: new Date(+preparedAt + 1000) } });
    await db.prisma.lanPreparedSnapshot.create({ data: { preparationId: grantId, checkpoint: 0n,
      manifest: { payload: { selectedPatientIds: [patientId] } }, encryptedPayload: Buffer.alloc(29), keyId: "synthetic-never-decrypt" } });
    await assert.rejects(db.prisma.patient.update({ where: { id: patientId }, data: { firstName: "changed after expiry" } }), /CLINIC_SCOPE_PAUSED/);
    await assert.rejects(db.prisma.userMfaFactor.update({ where: { userId: f.ids.user }, data: { version: { increment: 1 } } }), /CLINIC_SCOPE_PAUSED/);
    await db.prisma.userMfaFactor.update({ where: { userId: f.ids.user }, data: { lastAcceptedStep: 10n } });
    const first = await x.admit();
    await assert.rejects(db.prisma.$transaction(async tx => {
      await x.authority.claim(tx, [first]);
      await tx.doctor.update({ where: { id: f.ids.doctor }, data: { specialization: "affects both dates" } });
      await x.authority.complete(tx, [first]);
    }, { isolationLevel: "RepeatableRead" }), /CLINIC_SCOPE_PAUSED/);
    assert.equal((await db.prisma.lanWriteIntent.findUnique({ where: { id: first } })).ownerXid, null);
    await x.authority.recoverAbort(first);
    const requests = [f.scopeId, scopeId].sort().map(scopeId => ({ scopeId, intentId: randomUUID() }));
    await x.authority.reserve(requests, "a".repeat(64));
    for (const row of requests) {
      const message = await x.authority.intentMessage(row.intentId);
      await x.authority.acknowledge(row.intentId, signedControl({ ...bindIntent(message.payload), kind: "BLOCKED_ACK", issuer: f.serverId, audience: "eopd-cloud" }, f.appliance, Date.now()));
    }
    await db.prisma.$transaction(async tx => {
      const ids = requests.map(row => row.intentId); await x.authority.claim(tx, ids);
      await tx.doctor.update({ where: { id: f.ids.doctor }, data: { specialization: "Both scopes admitted" } });
      await x.authority.complete(tx, ids);
    }, { isolationLevel: "RepeatableRead" });
    assert.equal((await db.prisma.lanClinicScope.findUnique({ where: { id: f.scopeId } })).checkpoint, 1n);
    assert.equal((await db.prisma.lanClinicScope.findUnique({ where: { id: scopeId } })).checkpoint, 1n);
  } finally { await db.close(); }
});
