import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createBillingFixture, financialCommand, billInput } from "./support/lan-billing-fixture.js";
import { createLocalQueue } from "../../src/lan/queue/service.js";
import { canonical, hash } from "../../src/lan/security/envelopes.js";

const conflict = error => error.statusCode === 409 || error.code === "P2002";
const cash = row => ({ method: "CASH", amountPaid: row.snapshot.amountDue, receiptSeries: "SYNTHETIC-OR 2026", receiptNumber: "0000123" });
test("two prepared devices can record only one full cash settlement, retaining paper reference and actor", async () => {
  const x = await createBillingFixture({ source: "posted" });
  try {
    const snapshot = await x.snapshot(), row = snapshot.billing.visits[0], command = financialCommand(snapshot, row, "RECORD_CASH", cash(row));
    for (const actor of ["doctor", "staff"]) await assert.rejects(x.command(actor, command), error => error.statusCode === 403);
    for (const patch of [{ amountPaid: "0" }, { amountPaid: "100.14" }, { amountPaid: "100.16" }, { method: "ONLINE" },
      { receiptNumber: "" }, { receiptSeries: "" }, { expectedBillVersion: "1" }]) await assert.rejects(x.command("secretary", { ...command, ...patch }));
    const outcomes = await Promise.allSettled([x.command("secretary", command), x.command("secretary2", { ...command, operationId: randomUUID() })]);
    assert.equal(outcomes.filter(item => item.status === "fulfilled").length, 1);
    assert.equal(outcomes.filter(item => item.status === "rejected" && conflict(item.reason)).length, 1);
    const saved = await x.local.prisma.localCashCapture.findFirstOrThrow();
    assert.equal(saved.amountCents, 10015n); assert.equal(saved.receiptNumber, "0000123"); assert.equal(saved.receiptNumberKey, "123");
    assert.equal(saved.collectorUserId, x.actors.secretary.userId); assert.equal(+saved.collectedAt, x.at);
    assert.equal(saved.externalReference, `lan-cash:${x.f.serverId}:${saved.id}`);
    const winner = saved.deviceId === x.actors.secretary.deviceId ? "secretary" : "secretary2";
    const receipt = await x.local.prisma.localQueueCommand.findUniqueOrThrow({ where: { operationId: saved.id } });
    const recovered = createLocalQueue(x.queueOptions);
    const query = { operationId: saved.id, payloadHash: receipt.payloadHash };
    assert.deepEqual(await recovered.operation(await x.proof(winner, "/api/lan/v1/queue/operation", query), query), { state: "COMMITTED", result: receipt.result });
    const winningCommand = { ...command, operationId: saved.id };
    assert.deepEqual(await x.command(winner, winningCommand), { state: "COMMITTED", result: receipt.result });
    await assert.rejects(x.command(winner, { ...winningCommand, receiptNumber: "999" }), conflict);
    const current = (await x.snapshot()).billing.visits[0]; assert.equal(current.status, "CASH_RECORDED"); assert.equal(current.cash.status, "CASH_RECORDED_LOCALLY");
    await assert.rejects(x.command("secretary", financialCommand(await x.snapshot(), current, "SAVE_BILL", billInput(current))), conflict);
    await assert.rejects(x.command("secretary", financialCommand(await x.snapshot(), current, "RECORD_CASH", cash(current))), conflict);
    await assert.rejects(x.local.prisma.localBill.update({ where: { id_scopeId_epoch: { id: saved.billId, scopeId: saved.scopeId, epoch: saved.epoch } }, data: { version: 9n } }));
    await assert.rejects(x.local.prisma.localCashCapture.update({ where: { id: saved.id }, data: { amountCents: 1n } }));
    await x.lifecycle.seal(x.expected);
    assert.deepEqual(await x.operation(winner, query), { state: "COMMITTED", result: receipt.result });
    assert.equal(await x.local.prisma.localCashCapture.count(), 1); assert.equal(await x.local.prisma.localOperation.count(), 1);
  } finally { await x.close(); }
});

test("paper receipt uniqueness spans different bills and normalizes case and leading zeroes", async () => {
  const x = await createBillingFixture({ source: "posted", visits: 2 });
  try {
    let snapshot = await x.snapshot(), [first, second] = snapshot.billing.visits;
    await x.command("secretary", financialCommand(snapshot, first, "RECORD_CASH", cash(first)));
    snapshot = await x.snapshot(); second = snapshot.billing.visits.find(row => row.visitId === second.visitId);
    await assert.rejects(x.command("secretary2", financialCommand(snapshot, second, "RECORD_CASH", {
      ...cash(second), receiptSeries: "synthetic-or 2026", receiptNumber: "123" })), error => error.code === "P2002");
    assert.equal(await x.local.prisma.localCashCapture.count(), 1); assert.equal(await x.local.prisma.localBill.count(), 1);
    assert.equal(await x.local.prisma.localOperation.count(), 1);
  } finally { await x.close(); }
});

test("journal failure and expired access cannot leave cash, bill state or a misleading saved receipt", async () => {
  const x = await createBillingFixture();
  try {
    let snapshot = await x.snapshot(), row = snapshot.billing.visits[0];
    await assert.rejects(x.command("secretary", financialCommand(snapshot, row, "RECORD_CASH", cash(row))), conflict);
    await x.command("secretary", financialCommand(snapshot, row, "SAVE_BILL", billInput(row)));
    snapshot = await x.snapshot(); row = snapshot.billing.visits[0];
    const command = financialCommand(snapshot, row, "RECORD_CASH", cash(row));
    const gated = x.withDatabase(x.local.prisma.$extends({ query: { localOperation: { create() { throw new Error("Synthetic storage exhaustion"); } } } }));
    await assert.rejects(gated.queue.command(await x.proof("secretary", "/api/lan/v1/queue/command", command, gated.access), command));
    assert.equal(await x.local.prisma.localCashCapture.count(), 0); assert.equal((await x.local.prisma.localBill.findFirstOrThrow()).status, "POSTED");
    assert.equal(await x.local.prisma.localOperation.count(), 1); assert.equal(await x.local.prisma.localQueueCommand.count(), 1);
    assert.deepEqual(await x.operation("secretary", { operationId: command.operationId, payloadHash: hash(canonical(command)) }), { state: "UNKNOWN" });
    x.time(x.actors.secretary.bound.expiresAt + 1);
    await assert.rejects(x.command("secretary", command)); assert.equal(await x.local.prisma.localCashCapture.count(), 0);
  } finally { await x.close(); }
});

for (const source of ["active", "uncertain", "paid", "foreign-rate", "inconsistent"]) test(`${source} prepared financial state refuses cash and bill changes`, async () => {
  const x = await createBillingFixture({ source });
  try {
    const snapshot = await x.snapshot(), row = snapshot.billing.visits[0]; assert.ok(row.blocked);
    for (const [action, fields] of [["SAVE_BILL", billInput(row)], ["RECORD_CASH", cash(row)]]) {
      await assert.rejects(x.command("secretary", financialCommand(snapshot, row, action, fields)), conflict);
    }
    assert.equal(await x.local.prisma.localBill.count(), 0); assert.equal(await x.local.prisma.localCashCapture.count(), 0);
    assert.equal(await x.local.prisma.localOperation.count(), 0);
  } finally { await x.close(); }
});
