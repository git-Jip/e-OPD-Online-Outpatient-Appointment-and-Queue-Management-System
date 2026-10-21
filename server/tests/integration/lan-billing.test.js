import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createBillingFixture, financialCommand, billInput } from "./support/lan-billing-fixture.js";
import { createQueueFixture } from "./support/lan-queue-fixture.js";
import { canonical, hash, decryptStorage } from "../../src/lan/security/envelopes.js";
import { billAad } from "../../src/lan/billing/context.js";
import { minorUnits } from "../../../shared/lanMoney.js";

const conflict = error => error.statusCode === 409;
test("local consultation draft/post/edit retains exact immutable amounts and stable receipts", async () => {
  const x = await createBillingFixture();
  try {
    let snapshot = await x.snapshot(), row = snapshot.billing.visits[0];
    const input = financialCommand(snapshot, row, "SAVE_BILL", { ...billInput(row), post: false,
      lineItems: [{ label: "Synthetic sensitive service", amount: "0.10" }, { label: "Other service", amount: "0.20" }], totalDiscount: "0.05" });
    for (const actor of ["doctor", "staff"]) await assert.rejects(x.command(actor, input), error => error.statusCode === 403);
    const saved = await x.command("secretary", input);
    assert.equal(saved.result.amountDue, "100.40"); assert.equal(saved.result.status, "DRAFT");
    assert.deepEqual(await x.command("secretary", input), saved);
    assert.deepEqual(await x.operation("secretary", { operationId: input.operationId, payloadHash: hash(canonical(input)) }), saved);
    snapshot = await x.snapshot(); row = snapshot.billing.visits[0];
    assert.equal(row.snapshot.subtotal, "100.45");
    const old = await x.local.prisma.localBillRevision.findMany({ where: { billId: saved.result.billId }, orderBy: { version: "asc" } });
    assert.equal(old.length, 2);
    const before = Buffer.from(old[1].encryptedSnapshot);
    await x.command("secretary2", financialCommand(snapshot, row, "SAVE_BILL", { ...billInput(row), lineItems: row.snapshot.lineItems, totalDiscount: "0.05" }));
    snapshot = await x.snapshot(); row = snapshot.billing.visits[0]; assert.equal(row.status, "POSTED"); assert.equal(row.version, "2");
    const count = await x.local.prisma.localOperation.count();
    for (const patch of [{ rateId: randomUUID() }, { rateRevision: "stale" }, { totalDiscount: "1000000" }, { totalDiscount: row.snapshot.subtotal }, { expectedBillVersion: "1" }, { post: false }]) {
      await assert.rejects(x.command("secretary", { ...financialCommand(snapshot, row, "SAVE_BILL", billInput(row)), ...patch }));
    }
    assert.equal(await x.local.prisma.localOperation.count(), count);
    const retained = await x.local.prisma.localBillRevision.findUniqueOrThrow({ where: { billId_scopeId_epoch_version: { billId: old[1].billId, scopeId: old[1].scopeId, epoch: old[1].epoch, version: 1n } } });
    assert.deepEqual(Buffer.from(retained.encryptedSnapshot), before);
    assert.equal(before.includes(Buffer.from("Synthetic sensitive service")), false);
    assert.equal(JSON.stringify((await x.local.prisma.localQueueCommand.findMany()).map(item => item.result)).includes("Synthetic sensitive service"), false);
    const journal = await x.local.prisma.localOperation.findUniqueOrThrow({ where: { id: input.operationId } });
    const evidence = JSON.parse(decryptStorage(journal.encryptedPayload, x.queueOptions.storage.keys.get(journal.keyId), `LOCAL_OPERATION:${journal.id}`));
    assert.equal(evidence.financial.billSnapshot.amountDue, "100.40");
    for (const actor of ["doctor", "staff"]) assert.equal((await x.snapshot(actor)).billing, null);
  } finally { await x.close(); }
});

test("a prepared historical bill retains its original doctor fee despite a newer prepared rate", async () => {
  const x = await createBillingFixture({ source: "historical", closed: true });
  try {
    let snapshot = await x.snapshot(), row = snapshot.billing.visits[0];
    assert.equal(snapshot.session.status, "CLOSED"); assert.equal(row.snapshot.base.amount, "90.10");
    assert.equal(snapshot.billing.rates[0].amount, "100.15");
    await x.command("secretary", financialCommand(snapshot, row, "SAVE_BILL", { ...billInput(row), lineItems: [{ label: "Added service", amount: "0.15" }], totalDiscount: "0.05" }));
    snapshot = await x.snapshot(); row = snapshot.billing.visits[0];
    assert.equal(row.snapshot.base.amount, "90.10"); assert.equal(row.snapshot.amountDue, "90.20");
    const bill = await x.local.prisma.localBill.findFirstOrThrow({ include: { revisions: true } });
    assert.equal(bill.canonicalBillRevision, 4);
    const original = JSON.parse(decryptStorage(bill.revisions.find(item => item.version === 0n).encryptedSnapshot,
      x.queueOptions.storage.keys.get("synthetic"), billAad(bill, 0n)));
    assert.equal(minorUnits(original.preparedFinancial.amountDue), 9010n);
  } finally { await x.close(); }
});

test("unfinished visits, unknown doctors and registration draft IDs cannot acquire bills", async () => {
  const x = await createQueueFixture();
  try {
    const snapshot = await x.snapshot(); assert.deepEqual(snapshot.billing.visits, []);
    const rate = snapshot.billing.rates[0];
    for (const visitId of [x.f.ids.appointment, randomUUID()]) await assert.rejects(x.command("secretary", {
      operationId: randomUUID(), expectedRevision: snapshot.revision, action: "SAVE_BILL", visitId, expectedBillVersion: "0",
      rateId: rate.id, rateRevision: rate.updatedAt, lineItems: [], totalDiscount: "0", post: true }), conflict);
    assert.equal(await x.local.prisma.localBill.count(), 0); assert.equal(await x.local.prisma.localOperation.count(), 0);
    const registered = await x.command("staff", { operationId: randomUUID(), expectedRevision: snapshot.revision, action: "SAVE_REGISTRATION_DRAFT", expectedDraftVersion: "0",
      patient: { firstName: "Synthetic", lastName: "OnlyDraft", dateOfBirth: "1990-01-01", contactNumber: "09179999999", addressLine: "Synthetic draft address" } });
    const current = await x.snapshot();
    await assert.rejects(x.command("secretary", { operationId: randomUUID(), expectedRevision: current.revision, action: "SAVE_BILL",
      visitId: registered.result.draftId, expectedBillVersion: "0", rateId: rate.id, rateRevision: rate.updatedAt, lineItems: [], totalDiscount: "0", post: true }), conflict);
    assert.equal(await x.local.prisma.localBill.count(), 0); assert.equal(await x.local.prisma.localOperation.count(), 1);
  } finally { await x.close(); }
});
