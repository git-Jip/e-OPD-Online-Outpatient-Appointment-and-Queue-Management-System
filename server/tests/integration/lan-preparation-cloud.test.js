import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { accessFixture } from "./support/lan-access-fixtures.js";
import { insert, oldEvidence } from "./support/lan-fixtures.js";
import { createCloudAccess } from "../../src/clinic-outage/access.js";
import { createSnapshotProvider } from "../../src/clinic-outage/snapshotProvider.js";
import { selectedProjection } from "../../src/clinic-outage/projection.js";
import { canonical, hash, verifyEnvelope } from "../../src/lan/security/envelopes.js";

test("selected preparation is a minimized, signed, encrypted repeatable-read checkpoint across concurrent facts", async () => {
  const db = await createCloudTestDatabase();
  try {
    const now = Date.now(), f = await accessFixture(db, now);
    const storage = { activeKeyId: "test-storage", keys: new Map([["test-storage", randomBytes(32)]]) };
    const builder = createSnapshotProvider({ signer: f.signer, storage });
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(now);
    await db.client.query('UPDATE "Appointment" SET status=\'COMPLETED\', "appointmentDate"=$1 WHERE id=$2', [date, f.ids.appointment]);
    await db.client.query('UPDATE "QueueSession" SET "queueDate"=$1 WHERE id=$2', [date, f.ids.session]);
    const rateId = randomUUID(), checkoutId = randomUUID();
    await insert(db.client, "DoctorServicePriceRule", { id: rateId, doctorId: f.ids.doctor, code: "OPD_CONSULTATION", category: "APPOINTMENT",
      name: "Synthetic consultation", amount: "100.00", createdById: f.ids.user, updatedById: f.ids.user, updatedAt: new Date(now) });
    await insert(db.client, "PaymentCheckoutSession", { id: checkoutId, paymentId: f.ids.payment, lifecycle: "EXPIRED", billRevision: 0, updatedAt: new Date(now) });
    const before = await oldEvidence(db.client);
    // A second connection commits all five facts after the first record read.
    let raced = false;
    const racingBuilder = async (tx, context) => builder(new Proxy(tx, { get(target, key) {
      if (key !== "patient") return target[key];
      return new Proxy(target.patient, { get(model, name) {
        if (name !== "findMany") return model[name];
        return async args => { const result = await model.findMany(args);
          await db.client.query("BEGIN");
          await db.client.query('UPDATE "PatientProfile" SET "firstName"=\'Changed\' WHERE id=$1', [f.ids.patient]);
          await db.client.query('UPDATE "Appointment" SET diagnosis=\'Concurrent diagnosis\' WHERE id=$1', [f.ids.appointment]);
          await db.client.query('UPDATE "QueueEntry" SET status=\'CALLED\' WHERE id=$1', [f.ids.queue]);
          await db.client.query('UPDATE "DoctorServicePriceRule" SET amount=200 WHERE id=$1', [rateId]);
          await db.client.query('UPDATE "PaymentCheckoutSession" SET lifecycle=\'ACTIVE\' WHERE id=$1', [checkoutId]);
          await db.client.query("COMMIT"); raced = true; return result; };
      } });
    } }), context);
    racingBuilder.load = builder.load;
    const service = createCloudAccess({ database: db.prisma, signer: f.signer, buildSnapshot: racingBuilder, liveSession: async () => {}, now: () => now });
    const prepared = await service.prepare(f.prepare), snapshot = await db.prisma.$transaction(tx => builder.load(tx, prepared.grantId));
    assert.equal(raced, true);
    const projection = snapshot.projection;
    assert.equal(projection.patients[0].firstName, "Test"); assert.equal(projection.appointments[0].diagnosis, null);
    assert.equal(projection.queues[0].status, "WAITING"); assert.equal(projection.rates[0].amount, "100");
    assert.equal(projection.bills[0].checkoutSessions[0].lifecycle, "EXPIRED"); assert.equal(projection.bills[0].gatewayUncertain, false);
    const manifest = verifyEnvelope(snapshot.manifest, new Map([[f.signer.keyId, f.signer]]), {
      kind: "PREPARED_SNAPSHOT", grantId: prepared.grantId, scopeId: f.scopeId, checkpoint: "0", userId: f.ids.user }, now);
    assert.equal(manifest.dataHash, hash(canonical(projection)));
    const row = await db.prisma.lanPreparedSnapshot.findFirst();
    assert.equal(Buffer.from(row.encryptedPayload).includes(Buffer.from("Synthetic consultation")), false);
    const text = JSON.stringify(snapshot);
    for (const name of ["secretEnvelope", "password", "firebaseUid", "clerkSessionId", "addressLine", "requestPayload", "gatewayCheckoutUrl", "gatewayOperationToken"]) assert.equal(text.includes(name), false, name);
    assert.equal((await oldEvidence(db.client)).OfflineDevice.length, before.OfflineDevice.length);
    assert.equal(await db.prisma.lanCloudCheckpoint.count(), 0); // No writer fence yet: never ready.
    await assert.rejects(db.prisma.lanPreparedSnapshot.delete({ where: { preparationId_checkpoint: { preparationId: prepared.grantId, checkpoint: 0n } } }));
  } finally { await db.close(); }
});

test("selection excludes archived/unrelated patients and unsupported visits; unknown provider evidence blocks cash", async () => {
  const db = await createCloudTestDatabase();
  try {
    const f = await accessFixture(db), scope = await db.prisma.lanClinicScope.findUnique({ where: { id: f.scopeId } });
    await db.client.query('UPDATE "Appointment" SET "appointmentDate"=$1 WHERE id=$2', [scope.clinicDate, f.ids.appointment]);
    await db.client.query('UPDATE "QueueSession" SET "queueDate"=$1 WHERE id=$2', [scope.clinicDate, f.ids.session]);
    const context = { scope, actor: { userId: f.ids.user, roleCode: "DOCTOR" }, selectedPatientIds: [f.ids.patient, randomUUID()] };
    const project = () => db.prisma.$transaction(tx => selectedProjection(tx, context), { isolationLevel: "RepeatableRead" });
    let data = await project();
    assert.equal(data.patients.length, 1); assert.equal(data.appointments.length, 0); assert.equal(data.bills.length, 0);
    assert.equal(data.omittedActiveQueue, 1); assert.ok(data.blockers.includes("ACTIVE_QUEUE_NOT_FULLY_PREPARED"));
    assert.equal(data.exclusions.filter(row => row.reason === "VISIT_NOT_ELIGIBLE").length, 1);
    await db.client.query('UPDATE "Appointment" SET status=\'COMPLETED\' WHERE id=$1', [f.ids.appointment]);
    await db.client.query('UPDATE "Payment" SET "paymongoCheckoutSessionId"=\'SYNTHETIC-PROVIDER-ID\', "paymongoStatus"=NULL WHERE id=$1', [f.ids.payment]);
    data = await project();
    assert.equal(data.bills[0].gatewayUncertain, true); assert.equal(data.bills[0].cashEligible, false);
    assert.equal(JSON.stringify(data).includes("SYNTHETIC-PROVIDER-ID"), false);
    const ruleId = randomUUID();
    await insert(db.client, "DoctorServicePriceRule", { id: ruleId, doctorId: f.ids.doctor, code: "OPD_CONSULTATION", category: "APPOINTMENT",
      name: "Synthetic rate", amount: "100", createdById: f.ids.user, updatedById: f.ids.user, updatedAt: new Date() });
    await db.client.query('UPDATE "Payment" SET "paymongoCheckoutSessionId"=NULL, "paymongoStatus"=\'paid\', "paymongoPaymentId"=\'SYNTHETIC-PAID-EVIDENCE\', "isPosted"=true, "doctorServicePriceRuleId"=$2 WHERE id=$1', [f.ids.payment, ruleId]);
    data = await project();
    assert.equal(data.bills[0].gatewayUncertain, true); assert.equal(data.bills[0].cashEligible, false);
    assert.equal(JSON.stringify(data).includes("SYNTHETIC-PAID-EVIDENCE"), false);
    await db.client.query('UPDATE "Payment" SET "paymongoPaymentId"=NULL, "paymongoStatus"=NULL WHERE id=$1', [f.ids.payment]);
    assert.equal((await project()).bills[0].cashEligible, true);
    await db.client.query('UPDATE "Payment" SET "paymongoQrExpiresAt"=$2 WHERE id=$1', [f.ids.payment, new Date()]);
    data = await project();
    assert.equal(data.bills[0].gatewayUncertain, true); assert.equal(data.bills[0].cashEligible, false);
    assert.equal(JSON.stringify(data).includes("paymongoQrExpiresAt"), false);
    await insert(db.client, "ArchiveRecord", { id: randomUUID(), entityType: "PATIENT", entityId: f.ids.patient,
      snapshot: { synthetic: true }, archivedById: f.ids.user });
    const before = await oldEvidence(db.client);
    data = await project();
    assert.equal(data.patients.length, 0); assert.equal(data.appointments.length, 0); assert.equal(data.bills.length, 0);
    assert.equal(data.omittedActiveQueue, 1);
    assert.deepEqual(await oldEvidence(db.client), before);
  } finally { await db.close(); }
});
