import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { withOfflineTestDatabase } from "./support/offline-test-database.js";
import { claimTime, seedOfflineAuthority, seedOfflineClinic, snapshotOfflineOnlineData } from "./support/offline-authority-fixtures.js";
import { releaseOfflineQueueClaim } from "../../src/services/offlineQueueClaimService.js";
import { captureInput, createSyntheticPatientEffect, samplePayloads, seedCaptureAuthorities } from "./support/offline-capture-fixtures.js";
import { findOfflineActionReceipt, receiveOfflineAction, transitionOfflineActionReceipt } from "../../src/services/offlineActionReceiptService.js";

const identity = ({ userId, deviceId, actionId }) => ({ userId, deviceId, actionId });
const atCapture = { now: claimTime };
const later = new Date("2026-10-19T01:01:00.000Z");
const stateInput = (input, state, extra = {}) => ({ ...identity(input), state, actorUserId: input.userId, now: later, ...extra });

async function failingInsert(sql, table, run) {
  assert.ok(["OfflinePatientRegistrationDraft", "AuditLog"].includes(table));
  await sql.query(`CREATE FUNCTION "_offline_test_control"."reject_insert"() RETURNS trigger LANGUAGE plpgsql
    AS $$ BEGIN RAISE EXCEPTION 'Synthetic persistence failure'; END $$`);
  await sql.query(`CREATE TRIGGER "offline_test_reject" BEFORE INSERT ON "${table}"
    FOR EACH ROW EXECUTE FUNCTION "_offline_test_control"."reject_insert"()`);
  try { await run(); }
  finally {
    await sql.query(`DROP TRIGGER "offline_test_reject" ON "${table}"`);
    await sql.query('DROP FUNCTION "_offline_test_control"."reject_insert"()');
  }
}

test("capture migration preserves canonical/authority data and refuses destructive contraction", async (t) => {
  await withOfflineTestDatabase(async ({ database, sql, captureMigrationSql, rollbackCapture, verifySchema }) => {
    const clinic = await seedOfflineClinic(database);
    const authorities = await seedCaptureAuthorities(database, clinic);
    const before = await snapshotOfflineOnlineData(sql);
    const authorityBefore = await database.offlineAccessGrant.findMany({ orderBy: { id: "asc" } });
    await sql.query(captureMigrationSql);
    await t.test("additive upgrade matches the schema without changing existing values or authority", async () => {
      await verifySchema();
      assert.deepEqual(await snapshotOfflineOnlineData(sql), before);
      assert.deepEqual(await database.offlineAccessGrant.findMany({ orderBy: { id: "asc" } }), authorityBefore);
    });
    await t.test("empty staging rolls back/reapplies and future dependencies block contraction", async () => {
      await sql.query('CREATE TABLE "FutureCaptureDependency" ("id" uuid REFERENCES "OfflineActionReceipt"("id"))');
      await assert.rejects(rollbackCapture(), { code: "2BP01" });
      await sql.query('DROP TABLE "FutureCaptureDependency"');
      await rollbackCapture();
      assert.equal((await sql.query("SELECT to_regclass('\"OfflineActionReceipt\"') AS name")).rows[0].name, null);
      assert.deepEqual(await snapshotOfflineOnlineData(sql), before);
      await sql.query(captureMigrationSql);
      await verifySchema();
    });
    await t.test("unresolved cash delivered after fourteen days is retained and prevents rollback", async () => {
      const payload = samplePayloads(clinic, authorities)["cash.capture"];
      const input = captureInput(authorities.secretary, "cash.capture", payload);
      const receivedAt = new Date("2026-11-02T01:00:00.000Z");
      const receipt = await receiveOfflineAction(database, input, { now: receivedAt });
      assert.equal(receipt.state, "RECEIVED");
      assert.equal(receipt.receivedAt.getTime(), receivedAt.getTime());
      await transitionOfflineActionReceipt(database, stateInput(input, "WAITING_DEPENDENCY", {
        reasonCode: "BILL_NOT_RECEIVED", now: receivedAt,
      }));
      const cash = await database.offlineCashCapture.findUniqueOrThrow({ where: { receiptId: receipt.id } });
      assert.equal(cash.collectedAt.toISOString(), input.capturedAt);
      assert.equal(cash.amountCollectedCentavos, 70000);
      assert.deepEqual(cash.snapshot, payload.snapshot);
      await assert.rejects(rollbackCapture(), /preserve recovery and draining support/);
      await assert.rejects(database.offlineCashCapture.delete({ where: { receiptId: receipt.id } }));
      assert.equal((await findOfflineActionReceipt(database, identity(input))).state, "WAITING_DEPENDENCY");
      assert.deepEqual(await snapshotOfflineOnlineData(sql), before);
    });
  });
});

test("offline receipts preserve evidence and atomically acknowledge canonical effects", async (t) => {
  await withOfflineTestDatabase(async ({ database, sql, rollbackCapture }) => {
    const clinic = await seedOfflineClinic(database);
    const authorities = await seedCaptureAuthorities(database, clinic);
    const payloads = samplePayloads(clinic, authorities);
    const before = await snapshotOfflineOnlineData(sql);
    const inputFor = (kind, payload = payloads[kind]) => captureInput(
      kind === "patient.registration" ? authorities.staff : kind === "diagnosis.draft" ? authorities.doctor : authorities.secretary,
      kind, payload,
    );
    const receive = (input) => receiveOfflineAction(database, input, atCapture);
    await t.test("all five kinds stage original evidence without completing visits or crediting payments", async () => {
      for (const kind of Object.keys(payloads)) {
        const receipt = await receive(inputFor(kind));
        assert.equal(receipt.state, "RECEIVED");
        assert.equal(receipt.appliedAt, null);
        assert.equal(receipt.canonicalPaymentId, null);
      }
      assert.equal(await database.offlinePatientRegistrationDraft.count(), 1);
      assert.equal(await database.offlineConsultationHistory.count(), 1);
      const diagnosis = await database.offlineDiagnosisDraft.findFirstOrThrow();
      assert.equal(diagnosis.diagnosis, payloads["diagnosis.draft"].diagnosis);
      assert.deepEqual(await snapshotOfflineOnlineData(sql), before);
    });
    await t.test("concurrent equal submissions converge on one receipt and one payload", async () => {
      const input = inputFor("patient.registration");
      const count = await database.offlinePatientRegistrationDraft.count();
      const [first, second] = await Promise.all([receive(input), receive({ ...input, payload: {
        patient: Object.fromEntries(Object.entries(input.payload.patient).reverse()),
      } })]);
      assert.equal(first.id, second.id);
      assert.equal(await database.offlinePatientRegistrationDraft.count(), count + 1);
      assert.deepEqual((await database.offlinePatientRegistrationDraft.findUniqueOrThrow({ where: { receiptId: first.id } })).patient, input.payload.patient);
      for (const patch of [{ payload: { patient: { ...input.payload.patient, firstName: "Changed" } } },
        { capturedAt: "2026-10-19T01:00:00.001Z" }, { grantId: randomUUID() }]) {
        await assert.rejects(receive({ ...input, ...patch }), { details: { code: "OFFLINE_ACTION_CONTENT_MISMATCH" } });
      }
    });
    await t.test("racing different content under the same identity preserves the winner", async () => {
      const input = inputFor("patient.registration");
      const other = { ...input, payload: { patient: { ...input.payload.patient, firstName: "Competing" } } };
      const results = await Promise.allSettled([receive(input), receive(other)]);
      assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
      assert.equal(results.find((result) => result.status === "rejected").reason.details.code, "OFFLINE_ACTION_CONTENT_MISMATCH");
      assert.equal(await database.offlineActionReceipt.count({ where: { deviceId: input.deviceId, actionId: input.actionId } }), 1);
    });
    await t.test("action identities are scoped to the original device namespace", async () => {
      const input = inputFor("patient.registration");
      const anotherDevice = await seedOfflineAuthority(database, clinic, {
        ownerUserId: clinic.users.OPD_STAFF.id, grant: {
          roleCode: "OPD_STAFF", doctorId: null, queueSessionId: null, allowedActionKinds: ["patient.registration"], scope: {},
        },
      });
      const one = await receive(input);
      const two = await receive(captureInput(anotherDevice, input.kind, input.payload, { actionId: input.actionId }));
      assert.notEqual(one.id, two.id);
      assert.equal(one.actionId, two.actionId);
      assert.equal(await database.offlineActionReceipt.count({ where: { actionId: input.actionId } }), 2);
    });
    await t.test("another owner, unsupported format and invalid original capture windows are refused", async () => {
      const input = inputFor("patient.registration");
      await assert.rejects(receive({ ...input, userId: clinic.secretary.id }), { statusCode: 403 });
      await assert.rejects(receive({ ...input, formatVersion: 2 }), { name: "ZodError" });
      await assert.rejects(receive({ ...input, capturedAt: authorities.staff.grant.expiresAt.toISOString() }), { statusCode: 400 });
      await assert.rejects(receive({ ...input, capturedAt: "2026-10-18T23:59:59.999Z" }), { statusCode: 400 });
      await assert.rejects(receive({ ...input, capturedAt: "2026-10-19T01:00:00.001Z" }), { statusCode: 400 });
      await assert.rejects(receive({ ...inputFor("cash.capture"), userId: authorities.staff.input.userId,
        deviceId: authorities.staff.device.id, grantId: authorities.staff.grant.id }), { statusCode: 403 });
      assert.equal(await findOfflineActionReceipt(database, { ...identity(input), userId: clinic.secretary.id }), null);
    });
    await t.test("self dependencies, foreign claims and observations outside the claim window are refused", async () => {
      for (const [kind, key] of [["bill.draft", "historyActionId"], ["cash.capture", "billActionId"]]) {
        const input = inputFor(kind);
        input.payload = { ...input.payload, [key]: input.actionId };
        await assert.rejects(receive(input), { details: { code: "OFFLINE_INVALID_DEPENDENCY" } });
      }
      await assert.rejects(receive(inputFor("queue.history", { ...payloads["queue.history"], claimId: randomUUID() })), {
        details: { code: "OFFLINE_ACTION_CLAIM_MISMATCH" },
      });
      await assert.rejects(receive(inputFor("queue.history", { ...payloads["queue.history"],
        events: [{ sequence: 1, type: "FINISHED", occurredAt: "2026-10-19T00:59:59.999Z" }],
      })), { details: { code: "OFFLINE_ACTION_CLAIM_MISMATCH" } });
      await assert.rejects(receive(inputFor("cash.capture", { ...payloads["cash.capture"], collectedAt: "2026-10-19T01:01:00.000Z" })), {
        details: { code: "OFFLINE_INVALID_OBSERVATION_TIME" },
      });
    });
    await t.test("divergent histories, diagnoses and cash observations survive as separate evidence", async () => {
      const history = { ...payloads["queue.history"], localConsultationId: randomUUID() };
      await receive(inputFor("queue.history", history));
      await receive(inputFor("queue.history", { ...history, events: [{ ...history.events[0], type: "SKIPPED" }] }));
      assert.equal(await database.offlineConsultationHistory.count({ where: { localConsultationId: history.localConsultationId } }), 2);
      const diagnosesBefore = await database.offlineDiagnosisDraft.count();
      await receive(inputFor("diagnosis.draft", { ...payloads["diagnosis.draft"], diagnosis: "Separate clinical evidence" }));
      await receive(inputFor("diagnosis.draft", { ...payloads["diagnosis.draft"], diagnosis: "Competing clinical evidence" }));
      assert.equal(await database.offlineDiagnosisDraft.count(), diagnosesBefore + 2);
      const cash = { ...payloads["cash.capture"], paperReceiptReference: "PAPER-COMPETING" };
      await receive(inputFor("cash.capture", cash));
      await receive(inputFor("cash.capture", cash));
      assert.equal(await database.offlineCashCapture.count({ where: { paperReceiptReference: "PAPER-COMPETING" } }), 2);
      assert.deepEqual(await snapshotOfflineOnlineData(sql), before);
    });
    await t.test("pending payloads/identity cannot be changed, deleted or committed without staging", async () => {
      const receipt = await receive(inputFor("diagnosis.draft"));
      await assert.rejects(sql.query('UPDATE "OfflineDiagnosisDraft" SET diagnosis = \'overwrite\' WHERE "receiptId" = $1', [receipt.id]), { code: "23514" });
      await assert.rejects(sql.query('DELETE FROM "OfflineDiagnosisDraft" WHERE "receiptId" = $1', [receipt.id]), { code: "23514" });
      await assert.rejects(sql.query('UPDATE "OfflineActionReceipt" SET "payloadHash" = repeat(\'a\', 64) WHERE id = $1', [receipt.id]), { code: "23514" });
      const id = randomUUID();
      await assert.rejects(sql.query(`INSERT INTO "OfflineActionReceipt"
        (id, "actionId", "deviceId", "ownerUserId", "grantId", kind, "payloadHash", "capturedAt", "receivedAt", "updatedAt")
        VALUES ($1, $2, $3, $4, $5, 'patient.registration', repeat('a',64), $6, $6, $6)`, [
        id, randomUUID(), authorities.staff.device.id, authorities.staff.input.userId, authorities.staff.grant.id, claimTime,
      ]), { code: "23514" });
      assert.equal(await database.offlineActionReceipt.findUnique({ where: { id } }), null);
      await assert.rejects(sql.query('UPDATE "OfflineActionReceipt" SET state = \'APPLIED\' WHERE id = $1', [receipt.id]), { code: "23514" });
      await assert.rejects(sql.query('UPDATE "OfflineActionReceipt" SET state = \'WAITING_DEPENDENCY\' WHERE id = $1', [receipt.id]), { code: "23514" });
    });
    await t.test("a failed payload save rolls back the receipt and returns no sensitive database arguments", async () => {
      const input = inputFor("patient.registration");
      await failingInsert(sql, "OfflinePatientRegistrationDraft", async () => {
        await assert.rejects(receive(input), (error) => error.statusCode === 503
          && !JSON.stringify(error).includes(input.payload.patient.firstName));
      });
      assert.equal(await findOfflineActionReceipt(database, identity(input)), null);
    });
    await t.test("waiting, review and resolved states retain attribution without claiming application", async () => {
      const input = inputFor("diagnosis.draft");
      await receive(input);
      await transitionOfflineActionReceipt(database, stateInput(input, "WAITING_DEPENDENCY", { reasonCode: "HISTORY_NOT_RECEIVED" }));
      const review = await transitionOfflineActionReceipt(database, stateInput(input, "NEEDS_REVIEW", { reasonCode: "DIAGNOSIS_CHANGED" }));
      assert.equal(review.appliedAt, null);
      assert.equal(review.canonicalAppointmentId, null);
      const resolved = await transitionOfflineActionReceipt(database, stateInput(input, "RESOLVED", { resolutionCode: "REVIEWED_DUPLICATE" }));
      assert.equal(resolved.resolvedByUserId, input.userId);
      assert.equal(resolved.appliedAt, null);
      assert.equal((await receive(input)).state, "RESOLVED");
      await assert.rejects(transitionOfflineActionReceipt(database, stateInput(input, "RESOLVED", { resolutionCode: "CHANGED_OUTCOME" })), { statusCode: 409 });
    });
    await t.test("application requires an effect and commits its acknowledgement/audit once under concurrency", async () => {
      const input = inputFor("patient.registration");
      const receipt = await receive(input);
      await assert.rejects(transitionOfflineActionReceipt(database, stateInput(input, "APPLIED")), { statusCode: 400 });
      const patientsBefore = await database.patient.count();
      let effects = 0;
      const apply = () => transitionOfflineActionReceipt(database, stateInput(input, "APPLIED"), async (tx) => {
        effects += 1;
        return createSyntheticPatientEffect(tx, clinic);
      });
      const results = await Promise.all([apply(), apply()]);
      assert.equal(effects, 1);
      assert.equal(results[0].canonicalPatientId, results[1].canonicalPatientId);
      assert.equal(await database.patient.count(), patientsBefore + 1);
      assert.equal(await database.auditTrail.count({ where: { entityId: receipt.id, action: "OFFLINE_ACTION_APPLIED" } }), 1);
      await assert.rejects(transitionOfflineActionReceipt(database, stateInput(input, "WAITING_DEPENDENCY", { reasonCode: "LATE_RETRY" })), { statusCode: 409 });
    });
    await t.test("audit failure and outer transaction failure each roll back effect and acknowledgement", async () => {
      for (const mode of ["audit", "outer"]) {
        const input = inputFor("patient.registration");
        await receive(input);
        const patientsBefore = await database.patient.count();
        const apply = (db) => transitionOfflineActionReceipt(db, stateInput(input, "APPLIED"), (tx) => createSyntheticPatientEffect(tx, clinic));
        if (mode === "audit") await failingInsert(sql, "AuditLog", async () => {
          await assert.rejects(apply(database), { statusCode: 503 });
        });
        else await assert.rejects(database.$transaction(async (tx) => {
          await apply(tx);
          throw new Error("Synthetic outer failure");
        }), /Synthetic outer failure/);
        assert.equal(await database.patient.count(), patientsBefore);
        assert.equal((await findOfflineActionReceipt(database, identity(input))).state, "RECEIVED");
      }
    });
    await t.test("return-to-live fences new history but retains valid earlier observations", async () => {
      const releaseAt = new Date("2026-10-19T01:00:02.000Z");
      await database.offlineQueueClaim.update({ where: { id: authorities.claim.id }, data: { reconciledAt: later } });
      const returnedAt = new Date("2026-10-19T01:02:00.000Z");
      await releaseOfflineQueueClaim(database, { ...authorities.secretary.input, claimId: authorities.claim.id, now: returnedAt });
      const input = inputFor("queue.history");
      await assert.rejects(receiveOfflineAction(database, { ...input, capturedAt: returnedAt.toISOString() }, { now: returnedAt }), {
        details: { code: "OFFLINE_ACTION_CLAIM_MISMATCH" },
      });
      const validEarlier = await receiveOfflineAction(database, { ...input, actionId: randomUUID(), capturedAt: releaseAt.toISOString() }, { now: returnedAt });
      assert.equal(validEarlier.state, "RECEIVED");
    });
    await t.test("terminal payload cleanup preserves a durable replay tombstone and original outcome", async () => {
      const input = inputFor("patient.registration");
      const receipt = await receive(input);
      const applied = await transitionOfflineActionReceipt(database, stateInput(input, "APPLIED"), (tx) => createSyntheticPatientEffect(tx, clinic));
      await database.offlinePatientRegistrationDraft.delete({ where: { receiptId: receipt.id } });
      const retry = await receiveOfflineAction(database, input, { now: new Date("2026-11-09T01:00:00Z") });
      assert.equal(retry.canonicalPatientId, applied.canonicalPatientId);
      assert.equal(retry.receivedAt.getTime(), receipt.receivedAt.getTime());
      assert.equal(await database.offlinePatientRegistrationDraft.findUnique({ where: { receiptId: receipt.id } }), null);
      await assert.rejects(sql.query('DELETE FROM "OfflineActionReceipt" WHERE id = $1', [receipt.id]), { code: "23514" });
      await assert.rejects(rollbackCapture(), /replay tombstones exist/);
      const audits = JSON.stringify(await database.auditTrail.findMany({ where: { entityType: "OFFLINE_ACTION" } }));
      assert.equal(audits.includes(payloads["diagnosis.draft"].diagnosis), false);
      assert.equal(audits.includes(payloads["cash.capture"].paperReceiptReference), false);
      assert.equal(audits.includes(payloads["patient.registration"].patient.firstName), false);
    });
  }, { applyCapture: true });
});
