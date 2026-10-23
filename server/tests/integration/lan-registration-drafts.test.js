import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createQueueFixture } from "./support/lan-queue-fixture.js";
import { createLocalQueue } from "../../src/lan/queue/service.js";
import { canonical, hash, decryptStorage } from "../../src/lan/security/envelopes.js";

const patient = { firstName: "SYNTHETIC", lastName: "DRAFT PRIVATE", contactNumber: "09179999999", gender: "Female",
  dateOfBirth: "1990-01-01", addressLine: "Synthetic draft address", city: "Synthetic City", province: "Synthetic Province" };
const cmd = (snapshot, fields = {}) => ({ operationId: randomUUID(), expectedRevision: snapshot.revision,
  action: "SAVE_REGISTRATION_DRAFT", expectedDraftVersion: "0", patient, ...fields });

test("OPD drafts reopen durably, retain encrypted revisions and never become a local patient or visit", async () => {
  const x = await createQueueFixture();
  try {
    const snapshot = await x.snapshot("staff"), input = cmd(snapshot);
    const visits = await x.local.prisma.localClinicVisit.count(), entries = await x.local.prisma.localQueueEntry.count();
    for (const actor of ["doctor", "secretary"]) await assert.rejects(x.command(actor, input), error => error.statusCode === 403);
    const receipt = await x.command("staff", input), id = receipt.result.draftId;
    assert.equal(receipt.result.registrationStatus, "DRAFT_AWAITING_CLOUD");
    assert.deepEqual(await x.command("staff", input), receipt);
    assert.deepEqual(await x.operation("staff", { operationId: input.operationId, payloadHash: hash(canonical(input)) }), receipt);
    const recovered = createLocalQueue(x.queueOptions);
    let reopened = await recovered.snapshot(await x.proof("staff", "/api/lan/v1/queue/snapshot"));
    assert.deepEqual(reopened.registrationDrafts[0].patient, patient);
    for (const actor of ["doctor", "secretary", "secretary2"]) {
      const hidden = await x.snapshot(actor);
      assert.deepEqual(hidden.registrationDrafts, []); assert.equal(JSON.stringify(hidden).includes(patient.lastName), false);
    }
    assert.equal(reopened.patients.some(row => row.id === id), false);
    const edited = { ...patient, addressLine: "Corrected synthetic address" };
    await x.command("staff", cmd(reopened, { draftId: id, expectedDraftVersion: "1", patient: edited }));
    reopened = await x.snapshot("staff"); assert.equal(reopened.registrationDrafts[0].version, "2");
    assert.deepEqual(reopened.registrationDrafts[0].patient, edited);
    const count = await x.local.prisma.localOperation.count();
    await assert.rejects(x.command("staff", cmd(reopened, { draftId: id, expectedDraftVersion: "1" })), error => error.statusCode === 409);
    const forbidden = [
      ["staff", { action: "WALK_IN", patientId: id, scheduleId: x.scheduleId, startTime: "10:00", endTime: "10:15", reasonForVisit: "Synthetic" }],
      ["staff", { action: "ARRIVE", appointmentId: id }],
      ["doctor", { action: "SAVE_DIAGNOSIS", visitId: id, expectedEntryVersion: "0", expectedDiagnosisVersion: "0", diagnosis: "Must fail" }],
      ["secretary", { action: "COMPLETE_VISIT", entryId: id, expectedEntryVersion: "0", expectedDiagnosisVersion: "0" }],
      ["secretary", { action: "CREATE_BILL", patientId: id }],
    ];
    for (const [actor, fields] of forbidden) await assert.rejects(x.command(actor, { operationId: randomUUID(), expectedRevision: reopened.revision, ...fields }));
    assert.equal(await x.local.prisma.localOperation.count(), count);
    assert.equal(await x.local.prisma.localClinicVisit.count(), visits); assert.equal(await x.local.prisma.localQueueEntry.count(), entries);
    assert.equal(await x.local.prisma.localVisitCompletion.count(), 0);
    const revisions = await x.local.prisma.localRegistrationDraftRevision.findMany({ orderBy: { version: "asc" } });
    assert.equal(revisions.length, 2);
    for (const [index, row] of revisions.entries()) {
      assert.equal(row.authorUserId, x.actors.staff.userId);
      assert.equal(Buffer.from(row.encryptedPatient).includes(Buffer.from(patient.lastName)), false);
      const value = JSON.parse(decryptStorage(row.encryptedPatient, x.queueOptions.storage.keys.get(row.keyId), `LOCAL_REGISTRATION_DRAFT:${row.id}`));
      assert.deepEqual(value, index ? edited : patient);
      await assert.rejects(x.local.prisma.localRegistrationDraftRevision.delete({ where: { id: row.id } }));
    }
    await assert.rejects(x.queue.snapshot({ ...(await x.proof("staff", "/api/lan/v1/queue/snapshot")), token: x.actors.doctor.bound.token }));
  } finally { await x.close(); }
});

test("invalid demographics and failed storage cannot leave partial draft or journal rows", async () => {
  const x = await createQueueFixture();
  try {
    const snapshot = await x.snapshot("staff");
    for (const patch of [{ firstName: "x" }, { contactNumber: "invalid" }, { dateOfBirth: snapshot.clinicDate }, { addressLine: "x" }, { accountId: randomUUID() }]) {
      await assert.rejects(x.command("staff", cmd(snapshot, { patient: { ...patient, ...patch } })));
    }
    const database = x.local.prisma.$extends({ query: { localOperation: { create() { throw new Error("Synthetic storage failure"); } } } });
    const gated = x.withDatabase(database), input = cmd(snapshot);
    await assert.rejects(gated.queue.command(await x.proof("staff", "/api/lan/v1/queue/command", input, gated.access), input));
    assert.equal(await x.local.prisma.localRegistrationDraft.count(), 0); assert.equal(await x.local.prisma.localRegistrationDraftRevision.count(), 0);
    assert.equal(await x.local.prisma.localOperation.count(), 0); assert.equal(await x.local.prisma.localQueueCommand.count(), 0);
    assert.deepEqual((await x.snapshot("staff")).registrationDrafts, []);
  } finally { await x.close(); }
});
