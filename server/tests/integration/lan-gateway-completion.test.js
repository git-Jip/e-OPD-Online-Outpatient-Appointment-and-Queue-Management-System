import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { accessFixture } from "./support/lan-access-fixtures.js";
import { createCloudWriterRuntime } from "../../src/clinic-outage/writerRuntime.js";
import { createGatewayEvidence } from "../../src/clinic-outage/gatewayEvidence.js";
import { clinicWriterContext, configureClinicWriter, protectClinicService, runClinicTransaction } from "../../src/clinic-outage/writerContext.js";
import { retainedGatewayCall } from "../../src/clinic-outage/gatewayTraffic.js";
import { bindIntent, signedControl } from "../../src/clinic-outage/authorityProtocol.js";
import { recoverReviewedCheckout } from "../../src/clinic-outage/gatewayRecovery.js";
import { runSerializableTransaction } from "../../src/common/utils/transaction.js";
import { createGuardedWriterClient } from "../../src/clinic-outage/writerClient.js";

async function fixture({ checkout = false } = {}) {
  const db = await createCloudTestDatabase(); let timer, busy = false, ackError;
  try {
    const f = await accessFixture(db), scope = await db.prisma.lanClinicScope.findUniqueOrThrow({ where: { id: f.scopeId } });
    await db.prisma.appointment.update({ where: { id: f.ids.appointment }, data: { appointmentDate: scope.clinicDate } });
    let hosted;
    if (checkout) {
      const id = randomUUID(), idempotencyKey = randomUUID();
      const body = { data: { attributes: { line_items: [{ amount: 10000, currency: "PHP", quantity: 1 }],
        metadata: { payment_record_id: f.ids.payment, checkout_history_id: id, bill_revision: 0 } } } };
      await db.prisma.paymentCheckoutSession.create({ data: { id, paymentId: f.ids.payment, idempotencyKey, requestPayload: body } });
      hosted = { id, body, options: { method: "POST", body: JSON.stringify(body), headers: { "Idempotency-Key": idempotencyKey } } };
    }
    for (const migration of ["20261021180000_lan_domain_fences", "20261021190000_lan_gateway_evidence"])
      await db.client.query(await readFile(new URL(`../../prisma/migrations/${migration}/migration.sql`, import.meta.url), "utf8"));
    await db.prisma.lanClinicScope.update({ where: { id: f.scopeId }, data: { state: "CLOUD" } });
    await db.prisma.lanScopeFence.create({ data: { scopeId: f.scopeId, serverId: f.serverId, epoch: 1n } });
    const storage = { activeKeyId: "synthetic", keys: new Map([["synthetic", randomBytes(32)]]) }, evidence = createGatewayEvidence({ database: db.prisma, storage });
    const runtime = { ...createCloudWriterRuntime({ database: db.prisma, signer: f.signer, waitMs: 4000,
      buildSnapshot: async () => { throw new Error("No prepared grants in this isolated fixture."); } }), evidence };
    const configure = (database = db.prisma) => configureClinicWriter({ database, runtime: async () => runtime }); configure();
    timer = setInterval(async () => {
      if (busy) return; busy = true;
      try {
        for (const intent of await db.prisma.lanWriteIntent.findMany({ where: { state: "RESERVED" } })) {
          const message = await runtime.authority.intentMessage(intent.id);
          await runtime.authority.acknowledge(intent.id, signedControl({ ...bindIntent(message.payload), kind: "BLOCKED_ACK", issuer: f.serverId, audience: "eopd-cloud" }, f.appliance, Date.now()));
        }
      } catch (error) { ackError = error; }
      finally { busy = false; }
    }, 10);
    return { db, f, evidence, runtime, configure, hosted, async close() {
      clearInterval(timer); while (busy) await new Promise(resolve => setTimeout(resolve, 10));
      configureClinicWriter(undefined); await db.close(); assert.equal(ackError, undefined);
    } };
  } catch (error) { clearInterval(timer); configureClinicWriter(undefined); await db.close(); throw error; }
}
const rows = x => x.db.prisma.lanGatewayEvidence.findMany({ orderBy: { sourceKind: "asc" }, include: { application: true } });
const bytes = retained => retained.map(row => [row.id, row.contentHash, Buffer.from(row.encryptedPayload).toString("hex")]).sort((a, b) => a[0].localeCompare(b[0]));
const gatewayCall = call => retainedGatewayCall("/synthetic_intents", { method: "POST", body: JSON.stringify({ amount: 1000, currency: "PHP" }) }, call);

test("only an exact successful request/result pair completes with its admitted canonical transaction and retains its original ciphertext", async () => {
  const x = await fixture();
  try {
    let captured, externalCalls = 0;
    const save = protectClinicService(async function attachSyntheticGateway(paymentId) {
      const response = await gatewayCall(async () => { externalCalls++; return { id: "pi_synthetic_completed", attributes: { status: "active", client_key: "must-not-retain" } }; });
      captured = await rows(x); assert.ok(captured.every(row => row.application.state === "REVIEW"));
      assert.equal(await x.evidence.pendingForScopes(x.db.prisma, [x.f.scopeId]), true);
      return runClinicTransaction(x.db.prisma, tx => tx.paymentRecord.update({ where: { id: paymentId }, data: { paymongoPaymentIntentId: response.id, amountPaid: 10 } }));
    }, "payment:0");
    await save(x.f.ids.payment);
    const completed = await rows(x); assert.equal(completed.length, 2); assert.ok(completed.every(row => row.application.state === "APPLIED"));
    assert.deepEqual(bytes(completed), bytes(captured)); assert.equal(externalCalls, 1);
    assert.equal(await x.evidence.pendingForScopes(x.db.prisma, [x.f.scopeId]), false);
    const intent = await x.db.prisma.lanWriteIntent.findFirstOrThrow(); assert.equal(intent.state, "COMMITTED");
    const request = completed.find(row => row.sourceKind === "OUTBOUND_REQUEST"), result = completed.find(row => row.sourceKind === "OUTBOUND_RESULT");
    const original = await x.evidence.load(request.id), outcome = await x.evidence.load(result.id);
    assert.deepEqual(original.admission.intentIds, [intent.id]); assert.deepEqual(original.admission.scopeIds, [x.f.scopeId]); assert.equal(original.admission.payloadHash, intent.payloadHash);
    assert.equal(outcome.requestId, request.id); assert.equal(outcome.requestHash, request.contentHash); assert.deepEqual(outcome.admission, original.admission);
    assert.equal(outcome.result.attributes.client_key, undefined);
    await x.db.prisma.$transaction(async tx => { for (const row of completed) await x.evidence.applied(tx, row.id); });
    await assert.rejects(x.db.prisma.$transaction(tx => x.runtime.complete(tx, [intent.id])), /Owning transaction required/);
    assert.equal((await x.db.prisma.paymentRecord.findUniqueOrThrow({ where: { id: x.f.ids.payment } })).amountPaid.toString(), "10");
    assert.equal(await x.db.prisma.lanCloudCheckpoint.count({ where: { committed: true } }), 1);
  } finally { await x.close(); }
});

test("an exact idempotent checkout retry clears its lost response and definite rejection without rewriting original evidence", async () => {
  const x = await fixture({ checkout: true });
  try {
    let mode = "UNCERTAIN", failCommit = false, failedOnce = false, calls = 0;
    const broken = x.db.prisma.$extends({ query: { lanGatewayApplication: { async update({ args, query }) {
      const result = await query(args);
      if (failCommit && !failedOnce && args.data.state === "APPLIED") { failedOnce = true; throw new Error("Synthetic recovered commit failure"); }
      return result;
    } } } }); x.configure(broken);
    const invoke = protectClinicService(async function recoverSyntheticCheckout(_paymentId) {
      const response = await retainedGatewayCall("/checkout_sessions", x.hosted.options, async () => {
        calls++;
        if (mode === "UNCERTAIN") throw new Error("Synthetic lost hosted response");
        return mode === "FAILED" ? { ok: false, status: 422, data: {} } : { ok: true, status: 200, data: { data: { id: "cs_synthetic_exact_recovery" } } };
      }, x.f.ids.user);
      return runClinicTransaction(broken, tx => tx.paymentCheckoutSession.update({ where: { id: x.hosted.id },
        data: response.ok ? { lifecycle: "CREATED", gatewaySessionId: response.data.data.id } : { lifecycle: "FAILED" } }));
    }, "payment:0");
    await assert.rejects(invoke(x.f.ids.payment), /lost hosted response/);
    const retained = await rows(x); assert.equal(retained.length, 2);
    mode = "FAILED"; await invoke(x.f.ids.payment);
    const afterFailure = await rows(x);
    assert.equal(afterFailure.filter(row => row.application.state === "APPLIED").length, 2);
    assert.ok(afterFailure.filter(row => retained.some(old => old.id === row.id)).every(row => row.application.state === "REVIEW"));
    mode = "SUCCESS"; failCommit = true;
    await assert.rejects(invoke(x.f.ids.payment), /recovered commit failure/);
    assert.equal((await x.db.prisma.paymentCheckoutSession.findUniqueOrThrow({ where: { id: x.hosted.id } })).gatewaySessionId, null);
    assert.ok((await rows(x)).filter(row => retained.some(old => old.id === row.id)).every(row => row.application.state === "REVIEW"));
    failCommit = false; await invoke(x.f.ids.payment);
    const completed = await rows(x); assert.equal(completed.length, 8); assert.ok(completed.every(row => row.application.state === "APPLIED"));
    assert.deepEqual(bytes(completed.filter(row => retained.some(old => old.id === row.id))), bytes(retained));
    assert.equal(await x.evidence.pendingForScopes(x.db.prisma, [x.f.scopeId]), false);
    assert.equal((await x.db.prisma.paymentRecord.findUniqueOrThrow({ where: { id: x.f.ids.payment } })).amountPaid.toString(), "0");
    assert.equal(calls, 4); assert.ok(await x.db.prisma.auditTrail.count({ where: { action: "LAN_OUTBOUND_CHECKOUT_RECOVERED" } }));
  } finally { await x.close(); }
});

test("a serialization retry recovers the same hosted response under its new admission without another provider call", async () => {
  const x = await fixture({ checkout: true });
  try {
    let failedOnce = false, calls = 0;
    const broken = x.db.prisma.$extends({ query: { lanGatewayApplication: { async update({ args, query }) {
      const result = await query(args);
      if (!failedOnce && args.data.state === "APPLIED") { failedOnce = true; throw Object.assign(new Error("Synthetic serialization retry"), { code: "P2034" }); }
      return result;
    } } } }); x.configure(broken);
    const client = createGuardedWriterClient(broken);
    const invoke = protectClinicService(async function retrySyntheticHosted(_paymentId) {
      await retainedGatewayCall("/checkout_sessions", x.hosted.options, async () => {
        calls++; return { ok: true, status: 200, data: { data: { id: "cs_synthetic_serialized" } } };
      }, x.f.ids.user);
      return runSerializableTransaction(client, tx => tx.paymentCheckoutSession.update({ where: { id: x.hosted.id },
        data: { lifecycle: "CREATED", gatewaySessionId: "cs_synthetic_serialized" } }));
    }, "payment:0");
    await invoke(x.f.ids.payment);
    assert.equal(calls, 1); assert.equal(failedOnce, true);
    const retained = await rows(x); assert.equal(retained.length, 2); assert.ok(retained.every(row => row.application.state === "APPLIED"));
    assert.equal(await x.db.prisma.lanWriteIntent.count({ where: { state: "ABORTED" } }), 1);
    assert.equal(await x.db.prisma.lanWriteIntent.count({ where: { state: "COMMITTED" } }), 1);
    assert.equal(await x.evidence.pendingForScopes(x.db.prisma, [x.f.scopeId]), false);
  } finally { await x.close(); }
});

test("an attributable completed checkout review clears only its exact uncertain attempt", async () => {
  const x = await fixture({ checkout: true });
  try {
    const lost = protectClinicService(async function lostSyntheticCheckout(_paymentId) {
      return retainedGatewayCall("/checkout_sessions", x.hosted.options, async () => { throw new Error("Synthetic uncertain hosted request"); }, x.f.ids.user);
    }, "payment:0");
    await assert.rejects(lost(x.f.ids.payment), /uncertain hosted request/);
    const retained = await rows(x);
    const unrelated = await x.evidence.stage({ sourceKind: "OUTBOUND_RESULT", sourceId: randomUUID(), paymentId: x.f.ids.payment,
      scopeIds: [x.f.scopeId], eventpayload: { outcome: "UNCERTAIN", unrelated: true } });
    await x.evidence.markReview(unrelated.id);
    const review = protectClinicService(async function reviewSyntheticCheckout(paymentId) {
      return runClinicTransaction(x.db.prisma, async tx => {
        await tx.paymentCheckoutSession.update({ where: { id: x.hosted.id }, data: { lifecycle: "EXPIRED", gatewaySessionId: "cs_synthetic_reviewed",
          reconciliationStatus: "REVIEWED", reviewedAt: new Date(), reviewedById: x.f.ids.user, reviewNote: "Synthetic confirmed expiry" } });
        await recoverReviewedCheckout(tx, x.hosted.id, x.f.ids.user);
        return tx.paymentRecord.findUniqueOrThrow({ where: { id: paymentId } });
      });
    }, "payment:0");
    await review(x.f.ids.payment);
    const completed = await rows(x);
    assert.ok(completed.filter(row => retained.some(old => old.id === row.id)).every(row => row.application.state === "APPLIED"));
    assert.deepEqual(bytes(completed.filter(row => retained.some(old => old.id === row.id))), bytes(retained));
    assert.equal(completed.find(row => row.id === unrelated.id).application.state, "REVIEW");
  } finally { await x.close(); }
});

test("a lost canonical commit rolls payment, checkpoint and both applied markers back while keeping independent provider evidence", async () => {
  const x = await fixture();
  try {
    let attempted = 0, captured;
    const broken = x.db.prisma.$extends({ query: { lanGatewayApplication: { async update({ args, query }) {
      const result = await query(args); if (args.data.state === "APPLIED" && ++attempted === 2) throw new Error("Synthetic lost canonical commit"); return result;
    } } } }); x.configure(broken);
    const save = protectClinicService(async function failedGatewayCommit(paymentId) {
      await gatewayCall(async () => ({ id: "pi_synthetic_not_committed" })); captured = await rows(x);
      return runClinicTransaction(broken, tx => tx.paymentRecord.update({ where: { id: paymentId }, data: { amountPaid: 10 } }));
    }, "payment:0");
    await assert.rejects(save(x.f.ids.payment), /Synthetic lost canonical commit/); assert.equal(attempted, 2);
    const retained = await rows(x); assert.equal(retained.length, 2); assert.ok(retained.every(row => row.application.state === "REVIEW"));
    assert.deepEqual(bytes(retained), bytes(captured));
    assert.equal((await x.db.prisma.paymentRecord.findUniqueOrThrow({ where: { id: x.f.ids.payment } })).amountPaid.toString(), "0");
    assert.equal(await x.db.prisma.lanCloudCheckpoint.count({ where: { committed: true } }), 0);
    assert.equal((await x.db.prisma.lanWriteIntent.findFirstOrThrow()).state, "ABORTED");
  } finally { await x.close(); }
});

test("returned HTTP success, failed/uncertain calls and incomplete pairs do not clear evidence without an owning canonical completion", async () => {
  const x = await fixture();
  try {
    const invoke = protectClinicService(async function uncommittedGateway(_paymentId, mode) {
      const result = await gatewayCall(async () => {
        if (mode === "UNCERTAIN") throw Object.assign(new Error("Synthetic uncertain provider"), { statusCode: 504 });
        return mode === "FAILED" ? { ok: false, status: 422, data: { code: "synthetic_rejected" } } : { id: "pi_synthetic_unattached" };
      });
      if (mode === "EMPTY_COMMIT") await runClinicTransaction(x.db.prisma, tx => tx.paymentRecord.findUnique({ where: { id: x.f.ids.payment } }));
      if (mode === "FAILED") await runClinicTransaction(x.db.prisma, tx => tx.paymentRecord.update({ where: { id: x.f.ids.payment }, data: { paymongoStatus: "failed" } }));
      return result;
    }, "payment:0");
    await invoke(x.f.ids.payment, "SUCCESS"); await assert.rejects(invoke(x.f.ids.payment, "EMPTY_COMMIT"), /does not own this canonical transaction/);
    await assert.rejects(invoke(x.f.ids.payment, "UNCERTAIN"), /uncertain provider/); await invoke(x.f.ids.payment, "FAILED");
    const stage = x.evidence.stage;
    x.runtime.evidence = { ...x.evidence, stage: input => input.sourceKind === "OUTBOUND_RESULT" ? Promise.reject(new Error("Synthetic missing result storage")) : stage(input) };
    await assert.rejects(invoke(x.f.ids.payment, "SUCCESS"), /missing result storage/);
    const retained = await rows(x); assert.equal(retained.length, 9); assert.ok(retained.every(row => row.application.state === "REVIEW"));
    assert.equal(await x.evidence.pendingForScopes(x.db.prisma, [x.f.scopeId]), true);
    assert.equal((await x.db.prisma.paymentRecord.findUniqueOrThrow({ where: { id: x.f.ids.payment } })).amountPaid.toString(), "0");
    assert.equal(await x.db.prisma.lanCloudCheckpoint.count({ where: { committed: true } }), 1);
  } finally { await x.close(); }
});

test("conflicting result evidence arriving during the owning transaction rolls back canonical attachment and every completion marker", async () => {
  const x = await fixture();
  try {
    let captured;
    const save = protectClinicService(async function conflictingGatewayCommit(paymentId) {
      await gatewayCall(async () => ({ id: "pi_synthetic_conflict" })); captured = await rows(x);
      const pair = clinicWriterContext.getStore().gatewayPairs[0];
      return runClinicTransaction(x.db.prisma, async tx => {
        await tx.paymentRecord.update({ where: { id: paymentId }, data: { amountPaid: 10 } });
        const conflict = await x.evidence.stage({ sourceKind: "OUTBOUND_RESULT", sourceId: pair.sourceId,
          eventpayload: { requestId: pair.requestId, result: { id: "pi_synthetic_conflicting_variant" } }, scopeIds: [x.f.scopeId] });
        assert.equal(conflict.conflicting, true);
      });
    }, "payment:0");
    await assert.rejects(save(x.f.ids.payment));
    const retained = await rows(x); assert.equal(retained.length, 3); assert.ok(retained.every(row => row.application.state === "REVIEW"));
    assert.deepEqual(bytes(retained.filter(row => captured.some(old => old.id === row.id))), bytes(captured));
    assert.equal((await x.db.prisma.paymentRecord.findUniqueOrThrow({ where: { id: x.f.ids.payment } })).amountPaid.toString(), "0");
    assert.equal(await x.db.prisma.lanCloudCheckpoint.count({ where: { committed: true } }), 0);
  } finally { await x.close(); }
});
