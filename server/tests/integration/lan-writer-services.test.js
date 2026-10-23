import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { accessFixture } from "./support/lan-access-fixtures.js";
import { configureClinicWriter } from "../../src/clinic-outage/writerContext.js";
import { createCloudWriterRuntime } from "../../src/clinic-outage/writerRuntime.js";
import { signedControl, bindIntent } from "../../src/clinic-outage/authorityProtocol.js";

test("actual doctor service uses admitted transaction and preserves normal diagnosis rules; outage cannot bypass it", async () => {
  const db = await createCloudTestDatabase(); let applicationDatabase, timer, busy = false;
  const originalUrl = process.env.DATABASE_URL, originalMode = process.env.NODE_ENV;
  try {
    const f = await accessFixture(db), scope = await db.prisma.lanClinicScope.findUnique({ where: { id: f.scopeId } });
    await db.prisma.user.update({ where: { id: f.ids.user }, data: { emailVerifiedAt: new Date() } });
    await db.prisma.appointment.update({ where: { id: f.ids.appointment }, data: { appointmentDate: scope.clinicDate, status: "IN_CONSULTATION" } });
    await db.prisma.queue.update({ where: { id: f.ids.queue }, data: { status: "SERVING" } });
    await db.prisma.queueSession.update({ where: { id: f.ids.session }, data: { queueDate: scope.clinicDate } });
    await db.client.query(await readFile(new URL("../../prisma/migrations/20261021180000_lan_domain_fences/migration.sql", import.meta.url), "utf8"));
    await db.prisma.lanClinicScope.update({ where: { id: f.scopeId }, data: { state: "CLOUD" } });
    await db.prisma.lanScopeFence.create({ data: { scopeId: f.scopeId, serverId: f.serverId, epoch: 1n } });
    process.env.DATABASE_URL = db.url; process.env.NODE_ENV = "test";
    const { recordDoctorAppointmentDiagnosis } = await import("../../src/services/doctorModuleService.js");
    applicationDatabase = (await import("../../src/config/prisma.js")).rawPrisma;
    const runtime = createCloudWriterRuntime({ database: db.prisma, signer: f.signer, buildSnapshot: async () => { throw new Error("No grants in service guard fixture."); }, waitMs: 400 });
    configureClinicWriter({ database: db.prisma, runtime: async () => runtime });
    let connected = true;
    timer = setInterval(async () => {
      if (busy || !connected) return; busy = true;
      try { for (const row of await db.prisma.lanWriteIntent.findMany({ where: { state: "RESERVED" } })) {
        const message = await runtime.authority.intentMessage(row.id);
        await runtime.authority.acknowledge(row.id, signedControl({ ...bindIntent(message.payload), kind: "BLOCKED_ACK", issuer: f.serverId, audience: "eopd-cloud" }, f.appliance, Date.now()));
      } } catch { /* A terminal transaction can race this synthetic transport. */ }
      finally { busy = false; }
    }, 10);
    await recordDoctorAppointmentDiagnosis(f.ids.user, f.ids.appointment, { diagnosis: "Synthetic guarded diagnosis" });
    assert.equal((await db.prisma.appointment.findUnique({ where: { id: f.ids.appointment } })).diagnosis, "Synthetic guarded diagnosis");
    assert.equal(await db.prisma.lanCloudCheckpoint.count({ where: { committed: true } }), 1);
    const yesterday = new Date(+scope.clinicDate - 86400000), oldScopeId = randomUUID(), oldAppointmentId = randomUUID();
    const userId = randomUUID(), doctorId = randomUUID(), otherAppointmentId = randomUUID(), localSessionId = randomUUID(), otherSessionId = randomUUID();
    await db.prisma.user.create({ data: { id: userId, roleId: f.ids.role, email: `${userId}@eopd.test`, termsAcceptedAt: new Date(), termsVersion: "test" } });
    await db.prisma.doctor.create({ data: { id: doctorId, userId, firstName: "Other", lastName: "Synthetic", contactNumber: "09170000003", licenseNumber: "TEST", specialization: "Test" } });
    for (const [id, owner] of [[oldAppointmentId, f.ids.doctor], [otherAppointmentId, doctorId]]) await db.prisma.appointment.create({ data: {
      id, doctorId: owner, patientId: f.ids.patient, appointmentDate: yesterday, source: "WALK_IN", startTime: "09:00", endTime: "09:15", bookedById: f.ids.user, status: "CONFIRMED" } });
    for (const [id, owner] of [[localSessionId, f.ids.doctor], [otherSessionId, doctorId]]) await db.prisma.queueSession.create({ data: {
      id, doctorId: owner, queueDate: yesterday, status: "OPEN", openedById: f.ids.user } });
    await db.prisma.lanClinicScope.create({ data: { id: oldScopeId, serverId: f.serverId, doctorId: f.ids.doctor, clinicDate: yesterday, state: "LOCAL" } });
    await db.prisma.lanScopeFence.create({ data: { scopeId: oldScopeId, serverId: f.serverId, epoch: 1n } });
    const { expirePastAppointments } = await import("../../src/services/appointmentExpiryService.js");
    const { autoCloseEndedQueueSessions } = await import("../../src/services/queueSessionClosureService.js");
    const reports = [], previousWarn = console.warn; console.warn = value => reports.push(JSON.parse(value));
    try {
      assert.equal(await expirePastAppointments(), 1);
      assert.equal(await autoCloseEndedQueueSessions(), 1);
    } finally { console.warn = previousWarn; }
    assert.equal((await db.prisma.appointment.findUnique({ where: { id: oldAppointmentId } })).status, "CONFIRMED");
    assert.equal((await db.prisma.appointment.findUnique({ where: { id: otherAppointmentId } })).status, "EXPIRED");
    assert.equal((await db.prisma.queueSession.findUnique({ where: { id: localSessionId } })).status, "OPEN");
    assert.equal((await db.prisma.queueSession.findUnique({ where: { id: otherSessionId } })).status, "CLOSED");
    assert.equal(reports.filter(row => row.reason === "CLINIC_SCOPE_PAUSED" && row.count === 1).length, 2);
    assert.equal(await db.prisma.auditTrail.count({ where: { action: "APPOINTMENT_DIAGNOSIS_RECORDED" } }), 1);
    connected = false;
    await assert.rejects(recordDoctorAppointmentDiagnosis(f.ids.user, f.ids.appointment, { diagnosis: "Must not save without acknowledgment" }), /could not confirm exclusive/);
    await db.prisma.lanClinicScope.update({ where: { id: f.scopeId }, data: { state: "LOCAL" } });
    await assert.rejects(recordDoctorAppointmentDiagnosis(f.ids.user, f.ids.appointment, { diagnosis: "Must not save during local operation" }), /awaiting reconciliation/);
    const doctor = await import("../../src/services/doctorModuleService.js"), staff = await import("../../src/services/staffService.js");
    const financial = await import("../../src/services/staffOperationsService.js"), gateway = await import("../../src/services/paymentService.js");
    const admin = await import("../../src/services/adminService.js"), pricing = await import("../../src/services/doctorPriceRuleService.js");
    const patient = await import("../../src/services/patientService.js"), archive = await import("../../src/services/patientArchiveService.js");
    const mfa = await import("../../src/services/applicationMfaService.js");
    const checks = [
      [doctor.reviewDoctorAppointment, [f.ids.user, f.ids.appointment, {}]], [doctor.assignSecretaryAppointmentToQueue, [f.ids.user, f.ids.appointment]],
      [doctor.updateSecretaryQueueEntryStatus, [f.ids.user, f.ids.queue, "CALLED"]], [doctor.updateSecretaryQueueSessionStatus, [f.ids.user, f.ids.session, "CLOSED"]],
      [doctor.cancelDoctorAppointment, [f.ids.user, f.ids.appointment, {}]], [doctor.notifySecretaryQueueEntry, [f.ids.user, f.ids.queue, "NEAR"]],
      [staff.processStaffAppointment, [f.ids.user, f.ids.appointment, {}]], [staff.updateQueueEntryStatus, [f.ids.user, f.ids.queue, "CALLED"]],
      [financial.recordSecretaryPayment, [f.ids.user, f.ids.appointment, {}]], [financial.verifySecretaryPayment, [f.ids.user, f.ids.payment, {}]],
      [gateway.generatePayMongoPaymentQr, [f.ids.user, f.ids.payment]], [gateway.cancelPayMongoPaymentQr, [f.ids.user, f.ids.payment, "test"]],
      [gateway.createPatientPayMongoCheckout, [f.ids.patientUser, f.ids.payment, "https://eopd.test"]], [gateway.submitPatientPayment, [f.ids.patientUser, f.ids.payment, {}]],
      [pricing.createDoctorPriceRule, [{ actorUserId: f.ids.user }, {}]], [admin.updateManagedUserStatus, [{ actorUserId: f.ids.patientUser }, f.ids.user, "INACTIVE"]],
      [admin.updateRoleAccess, [{ actorUserId: f.ids.patientUser }, "DOCTOR", []]], [admin.archiveUser, [{ actorUserId: f.ids.patientUser }, f.ids.user, "test"]],
      [patient.updatePatientProfile, [{ actorUserId: f.ids.patientUser }, {}]], [archive.archivePatient, [{ actorUserId: f.ids.user }, f.ids.patient, "test"]],
      [mfa.resetApplicationMfaFactor, [{ userId: f.ids.user }]],
    ];
    for (const [operation, args] of checks) await assert.rejects(operation(...args), error => error.code === "CLINIC_SCOPE_PAUSED", operation.name);
    const auth = await import("../../src/services/authService.js"), email = `${f.ids.user}@eopd.test`;
    await db.prisma.user.update({ where: { id: f.ids.user }, data: { firebaseUid: `supabase:${f.ids.user}` } });
    const signIn = await auth.syncSupabaseUser({ user: {
      id: f.ids.user, email, email_confirmed_at: new Date().toISOString(),
    } }, { mode: "sign-in" });
    assert.equal(signIn.user.id, f.ids.user); // Existing verified sign-in survives local ownership.
    assert.equal((await db.prisma.appointment.findUnique({ where: { id: f.ids.appointment } })).diagnosis, "Synthetic guarded diagnosis");
    assert.equal(await db.prisma.lanCloudCheckpoint.count({ where: { committed: true } }), 1);
  } finally {
    clearInterval(timer); while (busy) await new Promise(resolve => setTimeout(resolve, 10));
    configureClinicWriter(undefined); await applicationDatabase?.$disconnect();
    if (originalUrl === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = originalUrl;
    if (originalMode === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = originalMode;
    await db.close();
  }
});
