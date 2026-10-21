import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createLanTestDatabase } from "./support/lan-test-database.js";
import { localFixture } from "./support/lan-local-database.js";
import { insert } from "./support/lan-fixtures.js";

test("additive clinical and registration migrations preserve an existing queue and immutable operation", async () => {
  const db = await createLanTestDatabase();
  const apply = name => readFile(new URL(`../../prisma/lan/migrations/${name}/migration.sql`, import.meta.url), "utf8").then(sql => db.client.query(sql));
  try {
    for (const name of ["20261021130000_local_journal", "20261021141000_local_daily_access", "20261021151000_local_prepared_snapshots",
      "20261021161000_local_ownership", "20261021210000_local_shared_queue"]) await apply(name);
    const f = await localFixture(db.client), visitId = randomUUID(), patientId = randomUUID(), operationId = randomUUID(), entryId = randomUUID();
    const scoped = { scopeId: f.scopeId, epoch: "1" };
    await insert(db.client, "LocalQueueState", { ...scoped, initializedCheckpoint: "0", status: "OPEN", lastIssuedNumber: 1 });
    await insert(db.client, "LocalClinicVisit", { id: visitId, ...scoped, patientId, bookingPath: "SCHEDULE", source: "WALK_IN", startTime: "10:00", endTime: "10:15", status: "IN_QUEUE" });
    await insert(db.client, "LocalQueueEntry", { id: entryId, ...scoped, patientId, visitId, queueNumber: 1, status: "WAITING" });
    const bytes = Buffer.from("retained synthetic ciphertext");
    await insert(db.client, "LocalOperation", { id: operationId, ...scoped, grantId: f.grantId, sequence: "1", kind: "LOCAL_QUEUE_COMMAND",
      payloadHash: "a".repeat(64), encryptedPayload: bytes, keyId: "synthetic", capturedAt: f.preparedAt });
    const before = (await db.client.query('SELECT * FROM "LocalOperation" WHERE id = $1', [operationId])).rows[0];
    await apply("20261021220000_local_diagnosis_completion"); await apply("20261021230000_local_registration_drafts");
    await apply("20261022000000_local_consultation_billing_cash");
    await apply("20261022000500_local_bill_source_guard");
    assert.deepEqual((await db.client.query('SELECT * FROM "LocalOperation" WHERE id = $1', [operationId])).rows[0], before);
    const visit = (await db.client.query('SELECT * FROM "LocalClinicVisit" WHERE id = $1', [visitId])).rows[0];
    assert.equal(visit.diagnosisVersion, "0"); assert.equal(visit.status, "IN_QUEUE"); assert.equal(visit.patientId, patientId);
    assert.equal((await db.client.query('SELECT status FROM "LocalQueueEntry" WHERE id = $1', [entryId])).rows[0].status, "WAITING");
    for (const table of ["LocalDiagnosisRevision", "LocalVisitCompletion", "LocalRegistrationDraft", "LocalRegistrationDraftRevision", "LocalBill", "LocalBillRevision", "LocalCashCapture"]) {
      assert.equal((await db.client.query(`SELECT count(*)::int AS count FROM "${table}"`)).rows[0].count, 0);
    }
    await assert.rejects(insert(db.client, "LocalBill", { id: randomUUID(), ...scoped, visitId, sourceCheckpoint: "0", status: "DRAFT",
      canonicalPaymentId: randomUUID(), canonicalBillRevision: null, createdByOperationId: operationId }), error => error.code === "23514");
    await assert.rejects(insert(db.client, "LocalVisitCompletion", { operationId, ...scoped, visitId,
      diagnosisHash: "b".repeat(64), completedByUserId: randomUUID(), completedAt: f.preparedAt }), error => error.code === "23514");
  } finally { await db.client.query("ROLLBACK"); await db.close(); }
});
