import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createQueueFixture } from "./support/lan-queue-fixture.js";
import { createBillingFixture, financialCommand, billInput } from "./support/lan-billing-fixture.js";
import { syncFixture } from "./support/lan-sync-fixture.js";
import { createCloudApplication } from "../../src/clinic-outage/application/coordinator.js";
import { createReconciliation } from "../../src/clinic-outage/reconciliation/service.js";
import { createCloudHandover } from "../../src/clinic-outage/handover.js";
import { createLocalHandover } from "../../src/lan/authority/handover.js";
import { createGatewayEvidence } from "../../src/clinic-outage/gatewayEvidence.js";

const actor = (x, name) => ({ userId: x.actors[name].userId, clerkSessionId: x.actors[name].clerkSessionId });
async function upload(x) {
  const f = syncFixture(x), rows = await f.rows(); x.cloudOnline(true); await x.tick();
  await f.service.submit(f.request(rows));
  const storage = { ...f.storage, keys: new Map([...f.storage.keys, ...x.queueOptions.storage.keys]) };
  return { rows, storage, apply: createCloudApplication({ database: x.cloud.prisma, storage }),
    review: createReconciliation({ database: x.cloud.prisma, storage, now: () => x.at }) };
}

test("current assigned personnel can resolve retained clinical evidence once, with stale, role and identity checks", async () => {
  const x = await createQueueFixture();
  try {
    await x.command("secretary", { action: "ARRIVE", operationId: randomUUID(), expectedRevision: (await x.snapshot()).revision, appointmentId: x.arrivalIds[0] });
    const f = await upload(x);
    await x.cloud.prisma.lanPreparation.update({ where: { id: f.rows[0].grantId }, data: { revokedAt: new Date(x.at + 1) } });
    await f.apply(x.expected);
    const id = (await x.cloud.prisma.lanOperationReceipt.findFirstOrThrow()).id;
    const summary = await f.review.summary(actor(x, "secretary"), x.expected);
    assert.equal(summary.counts.review, 1); assert.equal(summary.ready, false);
    assert.equal((await f.review.summary(actor(x, "doctor"), x.expected)).items.length, 0);
    await assert.rejects(f.review.receipt(actor(x, "doctor"), x.expected, id), e => e.statusCode === 403);
    const detail = await f.review.receipt(actor(x, "secretary"), x.expected, id);
    assert.equal(detail.patient.firstName, "Synthetic"); assert.equal(detail.patient.lastName, "Queue0");
    const input = { decisionId: randomUUID(), evidenceHash: detail.evidenceHash, currentHash: detail.currentHash, decision: "RETAIN_CANONICAL", reason: "Synthetic official record checked", confirmed: true };
    await assert.rejects(f.review.receipt(actor(x, "secretary"), x.expected, id, { ...input, currentHash: "a".repeat(64) }), e => e.statusCode === 409);
    await assert.rejects(f.review.receipt({ ...actor(x, "secretary"), clerkSessionId: "unbound" }, x.expected, id, input), e => e.statusCode === 403);
    assert.equal((await f.review.receipt(actor(x, "secretary"), x.expected, id, input)).state, "RESOLVED");
    assert.equal((await f.review.receipt(actor(x, "secretary"), x.expected, id, input)).state, "RESOLVED");
    await assert.rejects(f.review.receipt(actor(x, "secretary"), x.expected, id, { ...input, reason: "Changed synthetic decision" }), e => e.statusCode === 409);
    assert.equal(await x.cloud.prisma.lanReviewOutcome.count(), 1);
    assert.equal((await f.review.summary(actor(x, "secretary"), x.expected)).ready, true);
    assert.equal((await x.cloud.prisma.appointment.findUniqueOrThrow({ where: { id: x.arrivalIds[0] } })).status, "CONFIRMED");
  } finally { await x.close(); }
});

test("cash totals retain unresolved observations by original collector and book; retries cannot discard or duplicate money", async () => {
  const x = await createBillingFixture({ visits: 2 });
  try {
    for (let i = 0; i < 2; i++) {
      let s = await x.snapshot(), row = s.billing.visits[i];
      await x.command("secretary", financialCommand(s, row, "SAVE_BILL", billInput(row)));
      s = await x.snapshot(); row = s.billing.visits.find(r => r.visitId === row.visitId);
      await x.command(i ? "secretary2" : "secretary", financialCommand(s, row, "RECORD_CASH", { method: "CASH", amountPaid: row.snapshot.amountDue, receiptSeries: "SYNTHETIC BOOK", receiptNumber: String(101 + i) }));
    }
    const f = await upload(x), last = f.rows.at(-1);
    await x.cloud.prisma.lanPreparation.update({ where: { id: last.grantId }, data: { revokedAt: new Date(x.at + 1) } });
    await f.apply(x.expected);
    const summary = await f.review.summary(actor(x, "secretary"), x.expected);
    assert.equal(summary.ready, false); assert.equal(summary.totals.length, 1);
    assert.deepEqual([summary.totals[0].observed, summary.totals[0].applied, summary.totals[0].unresolved], ["200.30", "100.15", "100.15"]);
    assert.equal((await f.review.summary(actor(x, "doctor"), x.expected)).totals.length, 0);
    const receipt = await x.cloud.prisma.lanOperationReceipt.findUniqueOrThrow({ where: { serverId_operationId: { serverId: x.f.serverId, operationId: last.operationId } } });
    const detail = await f.review.receipt(actor(x, "secretary"), x.expected, receipt.id);
    assert.equal(detail.actions.includes("RETAIN_CANONICAL"), false);
    await assert.rejects(x.cloud.prisma.lanApplicationWork.update({ where: { receiptId: receipt.id }, data: { state: "RECEIVED" } }), /cannot regress/);
    const body = { decisionId: randomUUID(), evidenceHash: detail.evidenceHash, currentHash: detail.currentHash, decision: "MATCH_OFFICIAL_CASH", confirmed: true, reason: "Synthetic unmatched cash check" };
    await assert.rejects(f.review.receipt(actor(x, "secretary"), x.expected, receipt.id, body), e => e.statusCode === 409);
    await f.review.receipt(actor(x, "secretary"), x.expected, receipt.id, { ...body, decision: "RETRY_UNCHANGED_CAPTURE" });
    await f.apply(x.expected);
    assert.equal((await f.review.summary(actor(x, "secretary"), x.expected)).totals[0].unresolved, "100.15");
    assert.equal(await x.cloud.prisma.lanCashSettlement.count(), 1);
    await assert.rejects(x.cloud.prisma.lanApplicationWork.update({ where: { receiptId: receipt.id }, data: { state: "RECEIVED" } }), /cannot regress/);
  } finally { await x.close(); }
});

test("new provider evidence blocks an offered handover until an exact attributable checkout review is linked", async () => {
  let checkoutId, paymentId;
  const eventId = `synthetic-${randomUUID()}`;
  const x = await createQueueFixture({ beforePrepare: async ({ cloud, f, at }) => {
    const payment = await cloud.prisma.paymentRecord.findFirstOrThrow({ where: { appointmentId: f.ids.appointment } }); paymentId = payment.id;
    const checkout = await cloud.prisma.paymentCheckoutSession.create({ data: { paymentId, gatewayEventId: eventId, reconciliationStatus: "REVIEWED", reviewedAt: new Date(at), reviewedById: f.ids.user, reviewNote: "Synthetic reviewed exception" } }); checkoutId = checkout.id;
  } });
  try {
    await x.command("secretary", { action: "ARRIVE", operationId: randomUUID(), expectedRevision: (await x.snapshot()).revision, appointmentId: x.arrivalIds[0] });
    const f = await upload(x); await f.apply(x.expected);
    const cloud = createCloudHandover({ database: x.cloud.prisma, signer: x.f.signer, storage: f.storage, coverageHash: x.queueOptions.coverageHash, qualify: async () => x.queueOptions.coverageHash, now: () => x.at });
    let staged;
    const local = createLocalHandover({ ...x.queueOptions, wall: () => x.at, exchange: async (path, input) => {
      const response = await cloud[path.split("/").at(-1)](input);
      if (path === "handover/prepare" && !staged) staged = await createGatewayEvidence({ database: x.cloud.prisma, storage: f.storage }).stage({ sourceKind: "WEBHOOK", sourceId: eventId, paymentId, scopeIds: [x.expected.scopeId], eventpayload: { eventId, amount: 10000, currency: "PHP" } });
      return response;
    } });
    await local.advance(x.expected);
    assert.equal((await local.status(x.expected)).state, "HANDOVER");
    assert.equal((await x.cloud.prisma.lanClinicScope.findUniqueOrThrow({ where: { id: x.expected.scopeId } })).state, "HANDOVER");
    await assert.rejects(f.review.provider(actor(x, "staff"), x.expected, staged.id), e => e.statusCode === 403);
    const detail = await f.review.provider(actor(x, "secretary"), x.expected, staged.id);
    assert.equal(detail.reviewedCheckouts.length, 1);
    const body = { decisionId: randomUUID(), evidenceHash: detail.evidenceHash, checkoutId, reason: "Exact synthetic checkout review linked", confirmed: true };
    await assert.rejects(f.review.provider(actor(x, "secretary"), x.expected, staged.id, { ...body, checkoutId: randomUUID() }), e => e.statusCode === 409);
    const before = String((await x.cloud.prisma.paymentRecord.findUniqueOrThrow({ where: { id: paymentId } })).amountPaid);
    await f.review.provider(actor(x, "secretary"), x.expected, staged.id, body);
    await f.review.provider(actor(x, "secretary"), x.expected, staged.id, body);
    assert.equal(String((await x.cloud.prisma.paymentRecord.findUniqueOrThrow({ where: { id: paymentId } })).amountPaid), before);
    await assert.rejects(x.cloud.prisma.lanProviderResolution.deleteMany(), /immutable/);
    await local.advance(x.expected); assert.equal((await local.status(x.expected)).state, "CLOUD");
    assert.equal(await x.cloud.prisma.lanProviderResolution.count(), 1);
    assert.equal((await f.review.receipt(actor(x, "secretary"), x.expected, (await x.cloud.prisma.lanOperationReceipt.findFirstOrThrow()).id)).actions.length, 0);
  } finally { await x.close(); }
});
