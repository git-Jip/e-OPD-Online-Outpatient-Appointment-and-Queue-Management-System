import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { accessFixture } from "./support/lan-access-fixtures.js";
import { configureClinicWriter } from "../../src/clinic-outage/writerContext.js";
import { createCloudWriterRuntime } from "../../src/clinic-outage/writerRuntime.js";
import { createGatewayEvidence } from "../../src/clinic-outage/gatewayEvidence.js";
import { signedControl, bindIntent } from "../../src/clinic-outage/authorityProtocol.js";

test("actual hosted checkout requires fresh admission after PREPARING and retains provider traffic before sending", async () => {
  const db = await createCloudTestDatabase();
  const names = ["DATABASE_URL", "NODE_ENV", "JWT_SECRET", "PAYMONGO_SECRET_KEY", "PAYMONGO_PUBLIC_KEY"];
  const previous = Object.fromEntries(names.map(key => [key, process.env[key]])), originalFetch = globalThis.fetch;
  let applicationDatabase, timer, busy = false, acknowledgeAfterPreparation = false, calls = 0, outcome = "SUCCESS", acknowledgementError;
  globalThis.fetch = async () => { throw new Error("External network is disabled in this synthetic test."); };
  try {
    const f = await accessFixture(db), scope = await db.prisma.lanClinicScope.findUnique({ where: { id: f.scopeId } });
    await db.prisma.appointment.update({ where: { id: f.ids.appointment }, data: { appointmentDate: scope.clinicDate } });
    await db.prisma.paymentRecord.update({ where: { id: f.ids.payment }, data: { isPosted: true, status: "UNPAID" } });
    const extraBills = [];
    for (const hour of ["10", "11"]) {
      const appointment = await db.prisma.appointment.create({ data: { id: randomUUID(), doctorId: f.ids.doctor, patientId: f.ids.patient,
        appointmentDate: scope.clinicDate, startTime: `${hour}:00`, endTime: `${hour}:15`, source: "WALK_IN", bookedById: f.ids.user } });
      extraBills.push(await db.prisma.paymentRecord.create({ data: { appointmentId: appointment.id, subtotal: 100, amountDue: 100, method: "CASH", isPosted: true, status: "UNPAID" } }));
    }
    for (const migration of ["20261021180000_lan_domain_fences", "20261021190000_lan_gateway_evidence"])
      await db.client.query(await readFile(new URL(`../../prisma/migrations/${migration}/migration.sql`, import.meta.url), "utf8"));
    await db.prisma.lanClinicScope.update({ where: { id: f.scopeId }, data: { state: "CLOUD" } });
    await db.prisma.lanScopeFence.create({ data: { scopeId: f.scopeId, serverId: f.serverId, epoch: 1n } });
    Object.assign(process.env, { DATABASE_URL: db.url, NODE_ENV: "test", JWT_SECRET: "synthetic-checkout-test-secret-minimum32",
      PAYMONGO_SECRET_KEY: "sk_test_synthetic_lan_checkout", PAYMONGO_PUBLIC_KEY: "pk_test_synthetic_lan_checkout" });
    const { createPatientPayMongoCheckout } = await import("../../src/services/paymentService.js");
    applicationDatabase = (await import("../../src/config/prisma.js")).rawPrisma;
    const storage = { activeKeyId: "synthetic", keys: new Map([["synthetic", randomBytes(32)]]) };
    const evidence = createGatewayEvidence({ database: db.prisma, storage });
    const runtime = { ...createCloudWriterRuntime({ database: db.prisma, signer: f.signer,
      buildSnapshot: async () => { throw new Error("No grants in checkout fixture."); }, waitMs: 700 }), evidence };
    configureClinicWriter({ database: db.prisma, runtime: async () => runtime });
    timer = setInterval(async () => {
      if (busy) return; busy = true;
      try {
        // Acknowledge initial admission; intentionally withhold all subsequent
        // admissions once the checkout's PREPARING transaction has committed.
        if (!acknowledgeAfterPreparation && await db.prisma.paymentCheckoutSession.count()) return;
        for (const row of await db.prisma.lanWriteIntent.findMany({ where: { state: "RESERVED" } })) {
          const message = await runtime.authority.intentMessage(row.id);
          await runtime.authority.acknowledge(row.id, signedControl({ ...bindIntent(message.payload), kind: "BLOCKED_ACK",
            issuer: f.serverId, audience: "eopd-cloud" }, f.appliance, Date.now()));
        }
      } catch (error) { acknowledgementError = error; }
      finally { busy = false; }
    }, 10);
    globalThis.fetch = async (url, options) => {
      calls++;
      assert.ok(url.endsWith("/checkout_sessions")); assert.equal(options.method, "POST");
      assert.ok(options.headers["Idempotency-Key"]);
      const payload = JSON.parse(options.body), historyId = payload.data.attributes.metadata.checkout_history_id;
      const history = await db.prisma.paymentCheckoutSession.findUniqueOrThrow({ where: { id: historyId } });
      assert.equal(history.lifecycle, "PREPARING");
      const requests = await db.prisma.lanGatewayEvidence.findMany({ where: { sourceKind: "OUTBOUND_REQUEST" }, include: { application: true } });
      assert.equal(requests.length, calls);
      const applied = calls > 2 ? 2 : calls > 1 ? 1 : 0; // Attached and definitely rejected checkouts have canonical terminal outcomes.
      assert.equal(requests.filter(row => row.application.state === "APPLIED").length, applied);
      assert.equal(requests.filter(row => row.application.state === "REVIEW").length, calls - applied);
      const retained = await Promise.all(requests.map(row => evidence.load(row.id)));
      assert.ok(retained.every(row => row.path === "/checkout_sessions" && row.headers === undefined));
      assert.ok(retained.every(row => row.body.data.attributes.billing === undefined));
      if (outcome === "UNCERTAIN") throw Object.assign(new Error("Synthetic uncertain checkout outcome"), { statusCode: 504 });
      if (outcome === "REJECTED") return Response.json({ errors: [{ code: "synthetic_invalid_request" }] }, { status: 422 });
      return Response.json({ data: { id: calls === 1 ? "cs_synthetic_retained" : `cs_synthetic_${historyId.replaceAll("-", "")}`,
        attributes: { status: "active", checkout_url: "https://checkout.synthetic.invalid/session" } } });
    };
    await assert.rejects(createPatientPayMongoCheckout(f.ids.patientUser, f.ids.payment, "https://eopd.test"), { code: "CLINIC_SCOPE_PAUSED" });
    assert.equal(calls, 0);
    const preparing = await db.prisma.paymentCheckoutSession.findFirstOrThrow({ where: { paymentId: f.ids.payment } });
    assert.equal(preparing.lifecycle, "PREPARING");
    assert.ok((await db.prisma.paymentRecord.findUniqueOrThrow({ where: { id: f.ids.payment } })).gatewayOperationToken);
    assert.equal(await db.prisma.lanGatewayEvidence.count(), 0);
    assert.equal(await db.prisma.lanCloudCheckpoint.count({ where: { committed: true } }), 1);
    acknowledgeAfterPreparation = true;
    const checkout = await createPatientPayMongoCheckout(f.ids.patientUser, f.ids.payment, "https://eopd.test");
    assert.equal(checkout.checkoutSessionId, "cs_synthetic_retained"); assert.equal(calls, 1);
    assert.equal((await db.prisma.paymentCheckoutSession.findUniqueOrThrow({ where: { id: preparing.id } })).lifecycle, "ACTIVE");
    const result = await db.prisma.lanGatewayEvidence.findFirstOrThrow({ where: { sourceKind: "OUTBOUND_RESULT" }, include: { application: true } });
    assert.equal(result.application.state, "APPLIED");
    assert.equal((await evidence.load(result.id)).result.data.data.id, "cs_synthetic_retained");
    // Separate synthetic bills exercise definite rejection cleanup and an
    // uncertain transport result without resetting guarded payment facts.
    for (const [index, mode] of ["REJECTED", "UNCERTAIN"].entries()) {
      outcome = mode;
      await assert.rejects(createPatientPayMongoCheckout(f.ids.patientUser, extraBills[index].id, "https://eopd.test"), mode === "REJECTED" ? /could not be created/ : /uncertain checkout outcome/);
      const saved = await db.prisma.paymentRecord.findUniqueOrThrow({ where: { id: extraBills[index].id } });
      const history = await db.prisma.paymentCheckoutSession.findFirstOrThrow({ where: { paymentId: saved.id } });
      assert.equal(history.lifecycle, mode === "REJECTED" ? "FAILED" : "PREPARING");
      assert.equal(saved.gatewayOperationToken === null, mode === "REJECTED");
    }
    assert.equal(calls, 3); assert.equal(await db.prisma.lanGatewayEvidence.count(), 6);
    const retained = await db.prisma.lanGatewayEvidence.findMany();
    const originalBytes = retained.map(row => [row.id, Buffer.from(row.encryptedPayload).toString("hex")]);
    outcome = "SUCCESS";
    const recovered = await createPatientPayMongoCheckout(f.ids.patientUser, extraBills[1].id, "https://eopd.test");
    assert.match(recovered.checkoutSessionId, /^cs_synthetic_/);
    assert.equal(calls, 4);
    assert.equal(await db.prisma.lanGatewayApplication.count({ where: { state: { not: "APPLIED" } } }), 0);
    for (const [id, bytes] of originalBytes) assert.equal(Buffer.from((await db.prisma.lanGatewayEvidence.findUniqueOrThrow({ where: { id } })).encryptedPayload).toString("hex"), bytes);
    assert.equal(await db.prisma.auditTrail.count({ where: { action: "LAN_OUTBOUND_CHECKOUT_RECOVERED" } }) >= 2, true);
    assert.equal(acknowledgementError, undefined);
  } finally {
    clearInterval(timer); while (busy) await new Promise(resolve => setTimeout(resolve, 10));
    configureClinicWriter(undefined); await applicationDatabase?.$disconnect(); globalThis.fetch = originalFetch;
    for (const key of names) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
    await db.close();
  }
});
