import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { withOfflineTestDatabase } from "./support/offline-test-database.js";
import { preparationFixture, keyPair, proof } from "./support/offline-preparation-fixtures.js";
import { seedOfflineClinic, snapshotOfflineOnlineData } from "./support/offline-authority-fixtures.js";
import { createOfflinePreparationService } from "../../src/services/offlinePreparationService.js";
import { verifyOfflineGrant } from "../../../client/src/offline/grant.js";
import { createOfflineControllers } from "../../src/controllers/offlinePreparationController.js";
import { ensurePreparationQueueSession } from "../../src/services/offlinePreparationQueueService.js";
import { offlinePreparationOptions } from "../../src/services/offlinePreparationOptionsService.js";
import { projectOfflineDataset } from "../../src/services/offlineSnapshotService.js";

const options = { applyCapture: true, applyPreparation: true };
const rejectsCode = (run, code) => assert.rejects(run, (e) => e.details?.code === code);

test("secretary preparation opens an empty queue only for an eligible clinic window", async () => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await preparationFixture(database);
    const doctorUser = await database.user.create({ data: {
      email: `${randomUUID()}@offline.test.invalid`, roleId: f.clinic.users.DOCTOR.roleId,
      termsAcceptedAt: f.now, termsVersion: "offline-test",
    } });
    const doctor = await database.doctor.create({ data: {
      userId: doctorUser.id, firstName: "Second", lastName: "Doctor", specialization: "Test",
      contactNumber: randomUUID().slice(0, 20), licenseNumber: randomUUID(),
    } });
    await database.doctorSecretary.update({ where: { id: f.clinic.profile.id }, data: { assignedDoctorId: doctor.id } });
    const schedule = await database.doctorSchedule.create({ data: {
      doctorId: doctor.id, dayOfWeek: "MONDAY", startTime: "08:00", endTime: "17:00",
      effectiveFrom: new Date("2026-01-01T00:00:00Z"), createdById: doctorUser.id,
    } });
    const auth = f.auths.DOCTOR_SECRETARY;
    const request = (clinicWindowId = schedule.id, now = f.now) =>
      ensurePreparationQueueSession(database, auth, { clinicWindowId }, now);
    const count = () => database.queueSession.count({ where: { doctorId: doctor.id } });

    await rejectsCode(() => request(f.schedule.id), "OFFLINE_CLINIC_WINDOW_UNAVAILABLE");
    await rejectsCode(() => request(schedule.id, new Date("2026-10-19T09:00:00Z")), "OFFLINE_CLINIC_DAY_ENDED");
    const breakTime = await database.scheduleException.create({ data: {
      doctorId: doctor.id, exceptionDate: new Date("2026-10-19T00:00:00Z"),
      type: "UNAVAILABLE", startTime: "08:30", endTime: "09:30", createdById: doctorUser.id,
    } });
    await rejectsCode(() => request(), "OFFLINE_CLINIC_DAY_ENDED");
    assert.equal(await count(), 0, "a blocked or ended window creates no queue");
    await database.scheduleException.delete({ where: { id: breakTime.id } });

    const [first, retry] = await Promise.all([request(), request()]);
    assert.deepEqual(retry, first);
    assert.equal(await count(), 1);
    const opened = await database.queueSession.findUniqueOrThrow({ where: { id: first.queueSessionId } });
    assert.equal(opened.status, "OPEN");
    assert.equal(opened.lastIssuedNumber, 0);
    assert.equal(opened.currentlyServingNumber, null);
    assert.equal(opened.openedById, auth.userId);
    assert.equal(opened.queueDate.toISOString().slice(0, 10), "2026-10-19");
    assert.equal(await database.offlineQueueClaim.count(), 0, "opening does not take an offline claim");
    assert.equal((await offlinePreparationOptions(database, auth, f.now)).queueSessionId, opened.id);
    await database.doctorServicePriceRule.create({ data: { doctorId: doctor.id,
      code: "OPD_SCHEDULE_CONSULTATION", category: "APPOINTMENT", name: "Consultation", amount: "500.00",
      createdById: doctorUser.id, updatedById: doctorUser.id } });
    const automatic = await projectOfflineDataset(database, {
      context: { role: "DOCTOR_SECRETARY", doctorId: doctor.id, userId: auth.userId },
      selection: { preparationId: randomUUID(), deviceId: randomUUID(), clinicWindowId: schedule.id,
        queueSessionId: opened.id, patientIds: [] },
      clinicDate: "2026-10-19", generatedAt: f.now, grantId: randomUUID(),
    });
    assert.deepEqual(automatic.dataset.sections.queue, []);
    assert.deepEqual(automatic.dataset.sections.patients.map((patient) => patient.id), [f.clinic.patient.id]);

    await database.queueSession.update({ where: { id: opened.id }, data: { status: "PAUSED" } });
    await rejectsCode(() => request(), "OFFLINE_QUEUE_UNAVAILABLE");
    assert.equal((await offlinePreparationOptions(database, auth, f.now)).queueSessionId, null);
    assert.equal((await database.queueSession.findUniqueOrThrow({ where: { id: opened.id } })).status, "PAUSED");
    await database.queueSession.update({ where: { id: opened.id }, data: { status: "CLOSED" } });
    await rejectsCode(() => request(), "OFFLINE_QUEUE_UNAVAILABLE");
    assert.equal((await offlinePreparationOptions(database, auth, f.now)).queueSessionId, null);
    assert.equal((await database.queueSession.findUniqueOrThrow({ where: { id: opened.id } })).status, "CLOSED");
    await rejectsCode(() => ensurePreparationQueueSession(database, f.auths.OPD_STAFF, { clinicWindowId: schedule.id }, f.now),
      "OFFLINE_ROLE_NOT_ALLOWED");
  }, options);
});

test("preparation migration is additive, matches Prisma and protects evidence on rollback", async () => {
  await withOfflineTestDatabase(async ({ database, sql, preparationMigrationSql, rollbackPreparation, verifySchema }) => {
    await seedOfflineClinic(database);
    const before = await snapshotOfflineOnlineData(sql);
    await sql.query(preparationMigrationSql);
    assert.deepEqual(await snapshotOfflineOnlineData(sql), before);
    await verifySchema({ includePreparation: true });
    await rollbackPreparation();
    assert.deepEqual(await snapshotOfflineOnlineData(sql), before);
    await sql.query(preparationMigrationSql);
    const user = await database.user.findFirstOrThrow();
    await database.offlineAuthorityChallenge.create({ data: { ownerUserId: user.id, clerkSessionId: "sess_test_evidence",
      purpose: "ENROLL", nonce: "A".repeat(43), binding: {}, createdAt: new Date("2026-10-19T01:00:00Z"), expiresAt: new Date("2026-10-19T01:05:00Z") } });
    await assert.rejects(rollbackPreparation(), /rollback refused/);
    await assert.rejects(sql.query('DELETE FROM "OfflineAuthorityChallenge"'), { code: "23514" });
    await assert.rejects(sql.query('UPDATE "OfflineAuthorityChallenge" SET nonce = $1', ["B".repeat(43)]), { code: "23514" });
  }, { applyCapture: true });
});

test("installation enrollment, provisional preparation and activation are bounded and retry safe", async (t) => {
  await withOfflineTestDatabase(async ({ database, sql, rollbackPreparation }) => {
    const f = await preparationFixture(database);
    const onlineBefore = await snapshotOfflineOnlineData(sql);
    const installed = await f.enroll();
    let prepared;
    let activated;
    await t.test("enrollment proves key possession and retries keep the device identity", async () => {
      const again = await f.devices.enroll(installed.auth, installed.enrollmentInput);
      assert.deepEqual(again, installed.device);
      assert.equal(await database.offlineDevice.count(), 1);
      const challenge = await f.devices.challenge(installed.auth, { installationId: randomUUID(), publicKey: installed.pair.publicKey.export({ format: "jwk" }) });
      await rejectsCode(f.devices.enroll(installed.auth, { challengeId: challenge.challengeId, signature: proof(keyPair(), challenge) }), "OFFLINE_DEVICE_PROOF_INVALID");
      await rejectsCode(f.devices.enroll({ ...installed.auth, clerkSessionId: "sess_other_session_test" }, { challengeId: challenge.challengeId, signature: proof(installed.pair, challenge) }), "OFFLINE_CHALLENGE_UNAVAILABLE");
      f.setTime(new Date(f.now.getTime() + 300_000));
      await rejectsCode(f.devices.enroll(installed.auth, { challengeId: challenge.challengeId, signature: proof(installed.pair, challenge) }), "OFFLINE_CHALLENGE_UNAVAILABLE");
      f.setTime(f.now);
    });
    await t.test("provisional preparation cannot claim a queue or report Ready", async () => {
      prepared = await f.prepare(installed);
      assert.equal(prepared.result.state, "PROVISIONAL");
      assert.equal(prepared.result.readyForOffline, false);
      assert.equal(await database.offlineQueueClaim.count(), 0);
      assert.equal((await database.offlineAccessGrant.findUniqueOrThrow({ where: { id: prepared.result.grantId } })).activatedAt, null);
      assert.deepEqual(await f.preparation.prepare(installed.auth, prepared.input), prepared.result);
      await assert.rejects(f.activate(installed, prepared, { encryptedSnapshotSaved: false }));
      await rejectsCode(f.activate(installed, prepared, { manifestHash: "0".repeat(64) }), "OFFLINE_PREPARATION_CHANGED");
      assert.equal(await database.offlineGrantActivation.count(), 0);
    });
    await t.test("concurrent activation and a lost response return identical signed bytes and one claim", async () => {
      const results = await Promise.all(Array.from({ length: 3 }, () => f.activate(installed, prepared)));
      activated = results[0];
      assert.ok(results.every((r) => JSON.stringify(r) === JSON.stringify(activated)));
      assert.equal(activated.readyForOffline, false);
      assert.equal(activated.requiresLocalGrantSave, true);
      assert.equal(await database.offlineQueueClaim.count(), 1);
      const grant = await database.offlineAccessGrant.findUniqueOrThrow({ where: { id: prepared.result.grantId } });
      const raw = (await sql.query(`SELECT "createdAt" AT TIME ZONE 'UTC' AS created FROM "OfflineGrantActivation" WHERE "grantId" = $1`, [grant.id])).rows[0];
      assert.equal(raw.created.toISOString(), f.now.toISOString());
      const p = JSON.parse(Buffer.from(activated.grant.payload, "base64url").toString());
      assert.equal((await verifyOfflineGrant(activated.grant, { signing_v1: f.keys.signing.keys.signing_v1.jwk }, p, { now: f.now })).claimId, activated.claimId);
      await assert.rejects(database.offlineGrantActivation.update({ where: { grantId: grant.id }, data: { signedGrant: {} } }));
    });
    await t.test("best-effort activation records the signed storage result without claiming persistence", async () => {
      const staff = await f.enroll(f.auths.OPD_STAFF);
      const staffPreparation = await f.prepare(staff);
      const result = await f.activate(staff, staffPreparation, { persistenceVerified: false });
      assert.equal(result.persistenceVerified, false);
      const stored = await database.offlineGrantActivation.findUniqueOrThrow({ where: { grantId: result.grantId } });
      assert.equal(stored.persistenceVerified, false);
      const audit = await database.auditTrail.findFirstOrThrow({ where: { action: "OFFLINE_GRANT_ACTIVATED", entityId: result.grantId } });
      assert.equal(audit.newValues.persistenceVerified, false);
      assert.deepEqual(await f.activate(staff, staffPreparation, { persistenceVerified: true }), result,
        "an activation retry must return the original storage attestation");
      assert.equal((await database.offlineGrantActivation.findUniqueOrThrow({ where: { grantId: result.grantId } })).persistenceVerified, false);
    });
    await t.test("a second installation cannot activate the same clinic queue", async () => {
      const second = await f.enroll();
      const next = await f.prepare(second);
      await rejectsCode(f.activate(second, next), "OFFLINE_QUEUE_ALREADY_CLAIMED");
      assert.equal((await database.offlineAccessGrant.findUniqueOrThrow({ where: { id: next.result.grantId } })).activatedAt, null);
      assert.equal(await database.offlineQueueClaim.count(), 1);
      assert.equal(await database.offlineGrantActivation.count(), 2);
    });
    await t.test("missing production projector fails closed even if release and keys are enabled", async () => {
      const service = createOfflinePreparationService(f.deps);
      await rejectsCode(service.prepare(installed.auth, { ...prepared.input, signature: prepared.input.signature }), "OFFLINE_DATASET_NOT_AVAILABLE");
      const controllers = createOfflineControllers({ ...f.deps, releaseEnabled: () => true, projectDataset: null });
      assert.equal(controllers.preparationAvailable(), false);
    });
    await t.test("clinic records and cash remain unchanged; rollback refuses retained authority", async () => {
      assert.deepEqual(await snapshotOfflineOnlineData(sql), onlineBefore);
      await assert.rejects(rollbackPreparation(), /rollback refused/);
    });
  }, options);
});

test("role, permission, MFA, ownership and assignment changes cannot grant offline authority", async (t) => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await preparationFixture(database);
    const installed = await f.enroll();
    const prepared = await f.prepare(installed);
    await t.test("patient/admin and body-supplied authority are refused", async () => {
      await rejectsCode(f.devices.challenge(f.auths.PATIENT, { installationId: randomUUID(), publicKey: installed.pair.publicKey.export({ format: "jwk" }) }), "OFFLINE_ROLE_NOT_ALLOWED");
      await rejectsCode(f.devices.challenge({ ...installed.auth, role: "ADMIN" }, { installationId: randomUUID(), publicKey: installed.pair.publicKey.export({ format: "jwk" }) }), "OFFLINE_ROLE_NOT_ALLOWED");
      await assert.rejects(f.preparation.prepare(installed.auth, { ...prepared.input, role: "ADMIN", doctorId: f.clinic.doctor.id }));
      await rejectsCode(f.activate({ ...installed, auth: f.auths.DOCTOR }, prepared), "OFFLINE_PREPARATION_UNAVAILABLE");
    });
    await t.test("removed operational permission and inactive personnel profile are refused", async () => {
      const permission = await database.rolePermission.findFirstOrThrow({ where: { roleId: f.clinic.secretary.roleId } });
      await database.rolePermission.delete({ where: { roleId_permissionId: { roleId: permission.roleId, permissionId: permission.permissionId } } });
      await rejectsCode(f.activate(installed, prepared), "OFFLINE_PERSONNEL_NOT_AUTHORIZED");
      await database.rolePermission.create({ data: permission });
      await database.doctorSecretary.update({ where: { id: f.clinic.profile.id }, data: { isActive: false } });
      await rejectsCode(f.activate(installed, prepared), "OFFLINE_PROFILE_INACTIVE");
      await database.doctorSecretary.update({ where: { id: f.clinic.profile.id }, data: { isActive: true } });
    });
    await t.test("revoked MFA, suspended account and device are refused", async () => {
      await database.userMfaSession.update({ where: { userId_clerkSessionId: { userId: installed.auth.userId, clerkSessionId: installed.auth.clerkSessionId } }, data: { revokedAt: f.now } });
      await rejectsCode(f.activate(installed, prepared), "OFFLINE_MFA_REQUIRED");
      await database.userMfaSession.update({ where: { userId_clerkSessionId: { userId: installed.auth.userId, clerkSessionId: installed.auth.clerkSessionId } }, data: { revokedAt: null } });
      await database.user.update({ where: { id: installed.auth.userId }, data: { status: "SUSPENDED" } });
      await rejectsCode(f.activate(installed, prepared), "OFFLINE_PERSONNEL_NOT_AUTHORIZED");
      await database.user.update({ where: { id: installed.auth.userId }, data: { status: "ACTIVE" } });
      await database.offlineDevice.update({ where: { id: installed.device.deviceId }, data: { revokedAt: f.now, revocationReason: "Synthetic test revocation" } });
      await rejectsCode(f.activate(installed, prepared), "OFFLINE_DEVICE_UNAVAILABLE");
      assert.equal(await database.offlineGrantActivation.count(), 0);
    });
  }, options);
});

test("staff and doctor grants use server clinic boundaries and no invented clinic hours", async (t) => {
  await withOfflineTestDatabase(async ({ database }) => {
    const f = await preparationFixture(database);
    const staff = await f.enroll(f.auths.OPD_STAFF);
    await t.test("staff preparation has no doctor, queue claim or patient directory", async () => {
      const prepared = await f.prepare(staff);
      assert.equal(prepared.result.expiresAt, "2026-10-19T13:00:00.000Z");
      const result = await f.activate(staff, prepared);
      assert.equal(result.claimId, null);
      const payload = JSON.parse(Buffer.from(result.grant.payload, "base64url").toString());
      assert.equal(payload.doctorId, null);
      assert.deepEqual(payload.actions, ["patient.registration"]);
      await rejectsCode(f.prepare(staff, { patientIds: [f.clinic.patient.id] }), "OFFLINE_SCOPE_INVALID");
    });
    const doctor = await f.enroll(f.auths.DOCTOR);
    await t.test("doctor expiry uses the selected clinic end; missing/ended schedules deny preparation", async () => {
      const prepared = await f.prepare(doctor);
      assert.equal(prepared.result.expiresAt, "2026-10-19T09:00:00.000Z");
      assert.equal((await f.activate(doctor, prepared)).claimId, null);
      await rejectsCode(f.prepare(doctor, { clinicWindowId: randomUUID() }), "OFFLINE_CLINIC_WINDOW_UNAVAILABLE");
      f.setTime(new Date("2026-10-19T09:00:00Z"));
      await rejectsCode(f.prepare(doctor), "OFFLINE_CLINIC_DAY_ENDED");
      f.setTime(f.now);
    });
    await t.test("schedule changes, unavailable breaks and a closed queue stop activation", async () => {
      const prepared = await f.prepare(doctor);
      await database.doctorSchedule.update({ where: { id: f.schedule.id }, data: { endTime: "10:00" } });
      await rejectsCode(f.activate(doctor, prepared), "OFFLINE_CLINIC_WINDOW_CHANGED");
      await database.doctorSchedule.update({ where: { id: f.schedule.id }, data: { endTime: "17:00" } });
      const block = await database.scheduleException.create({ data: { doctorId: f.clinic.doctor.id,
        exceptionDate: f.clinic.queue.queueDate, type: "UNAVAILABLE", startTime: "10:00", endTime: "11:00", createdById: doctor.auth.userId } });
      assert.equal((await f.prepare(doctor)).result.expiresAt, "2026-10-19T02:00:00.000Z");
      f.setTime(new Date("2026-10-19T02:30:00Z"));
      await rejectsCode(f.prepare(doctor), "OFFLINE_CLINIC_DAY_ENDED");
      f.setTime(f.now);
      await database.scheduleException.delete({ where: { id: block.id } });
      const secretary = await f.enroll();
      const queuePrepared = await f.prepare(secretary);
      await database.queueSession.update({ where: { id: f.clinic.queue.id }, data: { status: "PAUSED" } });
      await rejectsCode(f.prepare(secretary), "OFFLINE_QUEUE_UNAVAILABLE");
      await rejectsCode(f.activate(secretary, queuePrepared), "OFFLINE_QUEUE_UNAVAILABLE");
      await database.queueSession.update({ where: { id: f.clinic.queue.id }, data: { status: "OPEN" } });
      await database.queueSession.update({ where: { id: f.clinic.queue.id }, data: { status: "CLOSED" } });
      await rejectsCode(f.activate(secretary, queuePrepared), "OFFLINE_QUEUE_UNAVAILABLE");
    });
  }, options);
});
