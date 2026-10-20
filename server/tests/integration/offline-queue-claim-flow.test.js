import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { acquireOfflineQueueClaim, releaseOfflineQueueClaim } from "../../src/services/offlineQueueClaimService.js";
import { withOfflineTestDatabase } from "./support/offline-test-database.js";
import { claimTime, seedOfflineAuthority, seedOfflineClinic } from "./support/offline-authority-fixtures.js";

test("offline queue claims serialize competing devices and retain history", async (t) => {
  await withOfflineTestDatabase(async ({ database, sql }) => {
    const clinic = await seedOfflineClinic(database);
    const before = await database.queueSession.findUniqueOrThrow({ where: { id: clinic.queue.id } });
    const first = await seedOfflineAuthority(database, clinic);
    const second = await seedOfflineAuthority(database, clinic, { ownerUserId: clinic.secretary2.id });
    const acquire = (input) => acquireOfflineQueueClaim(database, input);
    const release = (input) => releaseOfflineQueueClaim(database, input);
    let winner;
    let loser;
    let original;
    await t.test("an outer transaction failure rolls back the composed claim", async () => {
      await assert.rejects(database.$transaction(async (tx) => {
        const claim = await acquireOfflineQueueClaim(tx, first.input);
        assert.equal(claim.grantId, first.grant.id);
        throw new Error("Synthetic outer transaction failure");
      }), /Synthetic outer transaction failure/);
      assert.equal(await database.offlineQueueClaim.count(), 0);
    });
    await t.test("two simultaneous actors/devices produce exactly one active claim", async () => {
      const results = await Promise.allSettled([acquire(first.input), acquire(second.input)]);
      assert.equal(results.filter((result) => result.status === "fulfilled").length, 1,
        results.map((result) => result.status === "rejected" ? result.reason.stack : "Claim acquired").join("\n"));
      const index = results.findIndex((result) => result.status === "fulfilled");
      [winner, loser] = index === 0 ? [first, second] : [second, first];
      original = results[index].value;
      assert.equal(results[1 - index].reason.details.code, "OFFLINE_QUEUE_ALREADY_CLAIMED");
      assert.equal(await database.offlineQueueClaim.count({ where: { releasedAt: null } }), 1);
      const rows = await sql.query("SELECT indexdef FROM pg_indexes WHERE indexname = 'OfflineQueueClaim_one_unreleased_key'");
      assert.match(rows.rows[0].indexdef, /WHERE \("releasedAt" IS NULL\)/);
    });
    await t.test("same-device retry returns the original claim without extending expiry", async () => {
      const retry = await acquire({ ...winner.input, now: new Date(claimTime.getTime() + 1000) });
      assert.equal(retry.id, original.id);
      assert.equal(retry.expiresAt.getTime(), original.expiresAt.getTime());
      await assert.rejects(acquire(loser.input), { statusCode: 409 });
      await assert.rejects(database.offlineQueueClaim.create({ data: {
        ...original, id: randomUUID(), supersedesClaimId: null,
      } }), { code: "P2002" });
    });
    await t.test("wrong owner/device, staff role, altered scope and revoked authority fail closed", async () => {
      await assert.rejects(acquire({ ...winner.input, deviceId: loser.device.id }), { statusCode: 403 });
      await assert.rejects(acquire({ ...winner.input, userId: clinic.users.OPD_STAFF.id }), { statusCode: 403 });
      const otherQueue = await database.queueSession.create({ data: {
        doctorId: clinic.doctor.id, queueDate: new Date("2026-10-20T00:00:00Z"), openedById: clinic.secretary.id,
      } });
      await assert.rejects(acquire({ ...winner.input, queueSessionId: otherQueue.id }), { statusCode: 403 });
      const inactiveGrant = await seedOfflineAuthority(database, clinic, { grant: { activatedAt: null } });
      await assert.rejects(acquire(inactiveGrant.input), { statusCode: 409 });
      const noQueueAction = await seedOfflineAuthority(database, clinic, { grant: { allowedActionKinds: ["cash.capture"] } });
      await assert.rejects(acquire(noQueueAction.input), { statusCode: 403 });
      const unsupported = await seedOfflineAuthority(database, clinic, { grant: { formatVersion: 2 } });
      await assert.rejects(acquire(unsupported.input), { statusCode: 409 });
      await database.offlineDevice.update({ where: { id: loser.device.id }, data: {
        revokedAt: claimTime, revocationReason: "Synthetic revocation",
      } });
      await assert.rejects(acquire(loser.input), { statusCode: 409 });
      await assert.rejects(acquire({ ...winner.input, now: original.expiresAt }), { statusCode: 409 });
      await assert.rejects(acquire({ ...winner.input, expiresAt: new Date("2026-10-20T00:00:00Z") }), { name: "ZodError" });
      assert.equal(await database.offlineQueueClaim.count(), 1);
    });
    await t.test("account, role, assignment, doctor status and session closure are checked again", async () => {
      await database.user.update({ where: { id: winner.input.userId }, data: { status: "SUSPENDED" } });
      await assert.rejects(acquire(winner.input), { statusCode: 403 });
      await database.user.update({ where: { id: winner.input.userId }, data: { status: "ACTIVE" } });
      const secretaryRole = await database.role.findUniqueOrThrow({ where: { code: "DOCTOR_SECRETARY" } });
      await database.role.update({ where: { id: secretaryRole.id }, data: { isActive: false } });
      await assert.rejects(acquire(winner.input), { statusCode: 403 });
      await database.role.update({ where: { id: secretaryRole.id }, data: { isActive: true } });
      await database.doctorSecretary.update({ where: { userId: winner.input.userId }, data: { isActive: false } });
      await assert.rejects(acquire(winner.input), { statusCode: 403 });
      await database.doctorSecretary.update({ where: { userId: winner.input.userId }, data: { isActive: true } });
      const otherDoctorUser = await database.user.create({ data: {
        roleId: clinic.users.DOCTOR.roleId, email: `${randomUUID()}@offline.test.invalid`,
        termsAcceptedAt: claimTime, termsVersion: "offline-test", doctor: { create: {
          firstName: "Other", lastName: "Doctor", specialization: "Test", contactNumber: randomUUID().slice(0, 20),
          licenseNumber: randomUUID(),
        } },
      }, include: { doctor: true } });
      await database.doctorSecretary.update({ where: { userId: winner.input.userId }, data: { assignedDoctorId: otherDoctorUser.doctor.id } });
      await assert.rejects(acquire(winner.input), { statusCode: 403 });
      await database.doctorSecretary.update({ where: { userId: winner.input.userId }, data: { assignedDoctorId: clinic.doctor.id } });
      await database.user.update({ where: { id: clinic.users.DOCTOR.id }, data: { status: "INACTIVE" } });
      await assert.rejects(acquire(winner.input), { statusCode: 403 });
      await database.user.update({ where: { id: clinic.users.DOCTOR.id }, data: { status: "ACTIVE" } });
      await database.queueSession.update({ where: { id: clinic.queue.id }, data: { status: "PAUSED" } });
      await assert.rejects(acquire(winner.input), { details: { code: "OFFLINE_QUEUE_UNAVAILABLE" } });
      await database.queueSession.update({ where: { id: clinic.queue.id }, data: { status: "OPEN" } });
      await database.queueSession.update({ where: { id: clinic.queue.id }, data: { status: "CLOSED" } });
      await assert.rejects(acquire(winner.input), { statusCode: 409 });
      await database.queueSession.update({ where: { id: clinic.queue.id }, data: { status: "OPEN" } });
      const revoked = await seedOfflineAuthority(database, clinic, { grant: {
        revokedAt: claimTime, revocationReason: "Synthetic grant revocation",
      } });
      await assert.rejects(acquire(revoked.input), { statusCode: 409 });
      await assert.rejects(acquire({ ...winner.input, now: new Date("2026-10-20T01:00:00Z") }), { statusCode: 409 });
    });
    let replacement;
    let replacementAuthority;
    await t.test("expiry replacement retains the expired row and exact supersession linkage", async () => {
      replacementAuthority = await seedOfflineAuthority(database, clinic, { grant: { expiresAt: new Date("2026-10-19T10:00:00Z") } });
      replacement = await acquire({ ...replacementAuthority.input, now: original.expiresAt });
      const history = await database.offlineQueueClaim.findUniqueOrThrow({ where: { id: original.id } });
      assert.equal(history.releaseReason, "EXPIRED");
      assert.equal(history.releasedAt.getTime(), original.expiresAt.getTime());
      assert.equal(replacement.supersedesClaimId, original.id);
      assert.equal(await database.offlineQueueClaim.count(), 2);
      assert.equal(await database.offlineQueueClaim.count({ where: { releasedAt: null } }), 1);
      await assert.rejects(sql.query('UPDATE "OfflineQueueClaim" SET "releasedAt" = NULL, "releaseReason" = NULL WHERE "id" = $1', [original.id]), { code: "23514" });
    });
    await t.test("early release requires durable reconciliation and the original installation", async () => {
      const input = { ...replacementAuthority.input, claimId: replacement.id, now: new Date("2026-10-19T09:05:00Z") };
      await assert.rejects(release(input), { details: { code: "OFFLINE_RECONCILIATION_REQUIRED" } });
      await assert.rejects(release({ ...input, reconciled: true }), { name: "ZodError" });
      await assert.rejects(release({ ...winner.input, claimId: replacement.id }), { statusCode: 403 });
      // Simulate the later reconciliation transaction's durable completion marker.
      await database.offlineQueueClaim.update({ where: { id: replacement.id }, data: { reconciledAt: new Date("2026-10-19T09:03:00Z") } });
      const returned = await release(input);
      assert.equal(returned.releaseReason, "RETURNED_ONLINE");
      assert.equal((await release(input)).id, returned.id);
      await assert.rejects(acquire({ ...replacementAuthority.input, now: new Date("2026-10-19T09:06:00Z") }), {
        details: { code: "OFFLINE_GRANT_ALREADY_USED" },
      });
      const nextAuthority = await seedOfflineAuthority(database, clinic, { grant: { expiresAt: new Date("2026-10-19T10:00:00Z") } });
      const next = await acquire({ ...nextAuthority.input, now: new Date("2026-10-19T09:06:00Z") });
      assert.equal(next.supersedesClaimId, replacement.id);
    });
    await t.test("claims never rewrite canonical queue numbers, serving pointer or payment", async () => {
      const after = await database.queueSession.findUniqueOrThrow({ where: { id: clinic.queue.id } });
      for (const field of ["doctorId", "queueDate", "lastIssuedNumber", "currentlyServingNumber", "status"]) {
        assert.deepEqual(after[field], before[field]);
      }
      const entry = await database.queue.findUniqueOrThrow({ where: { id: clinic.entry.id } });
      assert.equal(entry.queueNumber, 7);
      assert.equal(entry.status, "SERVING");
      const bill = await database.paymentRecord.findUniqueOrThrow({ where: { id: clinic.payment.id } });
      assert.equal(bill.amountPaid.toFixed(2), "700.00");
      assert.equal(bill.billRevision, 2);
      await database.queueSession.update({ where: { id: clinic.queue.id }, data: { status: "PAUSED" } });
      assert.equal(await database.offlineQueueClaim.count({ where: { releasedAt: null } }), 1);
    });
  });
});
