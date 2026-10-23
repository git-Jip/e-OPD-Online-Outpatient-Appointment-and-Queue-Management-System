import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { accessFixture } from "./support/lan-access-fixtures.js";
import { configureClinicWriter, protectClinicService, holdClinicAdmission } from "../../src/clinic-outage/writerContext.js";
import { createGuardedWriterClient } from "../../src/clinic-outage/writerClient.js";
import { createCloudWriterRuntime } from "../../src/clinic-outage/writerRuntime.js";
import { bindIntent, signedControl } from "../../src/clinic-outage/authorityProtocol.js";

test("owning adapter fences callback, standalone and nested commands; partitions and changed inputs roll back", async t => {
  const db = await createCloudTestDatabase();
  try {
    const f = await accessFixture(db), day = (await db.prisma.lanClinicScope.findUnique({ where: { id: f.scopeId } })).clinicDate;
    await db.prisma.appointment.update({ where: { id: f.ids.appointment }, data: { appointmentDate: day } });
    await db.client.query(await readFile(new URL("../../prisma/migrations/20261021180000_lan_domain_fences/migration.sql", import.meta.url), "utf8"));
    await db.prisma.lanClinicScope.update({ where: { id: f.scopeId }, data: { state: "CLOUD" } });
    await db.prisma.lanScopeFence.create({ data: { scopeId: f.scopeId, serverId: f.serverId, epoch: 1n } });
    const buildSnapshot = async () => { throw new Error("No prepared grants in adapter fixture."); };
    const runtime = createCloudWriterRuntime({ database: db.prisma, signer: f.signer, buildSnapshot, waitMs: 500 }), client = createGuardedWriterClient(db.prisma);
    let connected = true, busy = false;
    const timer = setInterval(async () => {
      if (!connected || busy) return; busy = true;
      try {
        for (const intent of await db.prisma.lanWriteIntent.findMany({ where: { state: "RESERVED" } })) {
          const message = await runtime.authority.intentMessage(intent.id);
          await runtime.authority.acknowledge(intent.id, signedControl({ kind: "BLOCKED_ACK", issuer: f.serverId, audience: "eopd-cloud", ...bindIntent(message.payload) }, f.appliance, Date.now()));
        }
      } catch { /* The command may have terminalized while this test transport was running. */ }
      finally { busy = false; }
    }, 10);
    configureClinicWriter({ database: db.prisma, runtime: async () => runtime });
    try {
      await t.test("callback and standalone writes have same atomic checkpoints; nested helper reuses admission", async () => {
        const inner = protectClinicService(async id => client.appointment.update({ where: { id }, data: { diagnosis: "Nested synthetic" } }), "appointment:0");
        const command = protectClinicService(async id => client.$transaction(async () => {
          await inner(id);
          await client.patient.update({ where: { id: f.ids.patient }, data: { firstName: "Atomic synthetic" } });
        }), "appointment:0");
        await command(f.ids.appointment);
        assert.equal(await db.prisma.lanCloudCheckpoint.count(), 1);
        await inner(f.ids.appointment); assert.equal(await db.prisma.lanCloudCheckpoint.count(), 2);
        assert.ok((await db.prisma.lanWriteIntent.findMany()).every(row => row.state === "COMMITTED"));
      });
      await t.test("held gateway admission is consumed by the next canonical transaction; no lock spans external step", async () => {
        const command = protectClinicService(async id => {
          await holdClinicAdmission();
          const [waiting] = await db.prisma.lanWriteIntent.findMany({ where: { state: "ACKNOWLEDGED" } });
          assert.equal(waiting.ownerXid, null);
          await client.appointment.update({ where: { id }, data: { diagnosis: "After external step" } });
        }, "appointment:0");
        await command(f.ids.appointment);
        assert.equal(await db.prisma.lanWriteIntent.count({ where: { state: { in: ["RESERVED", "ACKNOWLEDGED"] } } }), 0);
      });
      await t.test("input mutation after admission rolls back facts and produces only an abort checkpoint", async () => {
        const command = protectClinicService(async (id, input) => client.$transaction(async tx => {
          await tx.appointment.update({ where: { id }, data: { diagnosis: input.diagnosis } }); input.diagnosis = "changed";
        }), "appointment:0");
        await assert.rejects(command(f.ids.appointment, { diagnosis: "Must roll back" }), /changed during mutation/);
        assert.equal((await db.prisma.appointment.findUnique({ where: { id: f.ids.appointment } })).diagnosis, "After external step");
      });
      await t.test("changed input during gateway admission cannot execute its external step", async () => {
        const input = { diagnosis: "original admitted input" }; let externalCalled = false;
        const originalBegin = runtime.begin;
        runtime.begin = async (...args) => { const ids = await originalBegin(...args); input.diagnosis = "changed while waiting"; return ids; };
        try {
          const command = protectClinicService(async (_id, _input) => { await holdClinicAdmission(); externalCalled = true; }, "appointment:0");
          await assert.rejects(command(f.ids.appointment, input), /changed while awaiting gateway admission/);
          assert.equal(externalCalled, false);
          assert.equal(await db.prisma.lanWriteIntent.count({ where: { state: { in: ["RESERVED", "ACKNOWLEDGED"] } } }), 0);
        } finally { runtime.begin = originalBegin; }
      });
      await t.test("a repeated held admission rechecks the command before another external step", async () => {
        const input = { amount: 100 }; let externalCalled = false;
        const command = protectClinicService(async (_id, input) => {
          await holdClinicAdmission(); input.amount = 200;
          await holdClinicAdmission(); externalCalled = true;
        }, "appointment:0");
        await assert.rejects(command(f.ids.appointment, input), /changed before gateway admission/);
        assert.equal(externalCalled, false);
        assert.equal(await db.prisma.lanWriteIntent.count({ where: { state: { in: ["RESERVED", "ACKNOWLEDGED"] } } }), 0);
      });
      await t.test("no acknowledgment or reconciling owner prevents actual domain mutation", async () => {
        connected = false;
        const command = protectClinicService(async id => client.appointment.update({ where: { id }, data: { diagnosis: "Unsafe partition write" } }), "appointment:0");
        await assert.rejects(command(f.ids.appointment), /could not confirm exclusive/);
        assert.equal((await db.prisma.appointment.findUnique({ where: { id: f.ids.appointment } })).diagnosis, "After external step");
        await db.prisma.lanClinicScope.update({ where: { id: f.scopeId }, data: { state: "RECONCILING" } });
        await assert.rejects(command(f.ids.appointment), /awaiting reconciliation/);
        await assert.rejects(client.appointment.update({ where: { id: f.ids.appointment }, data: { diagnosis: "Bypass wrapper" } }), /CLINIC_SCOPE_PAUSED/);
      });
    } finally { clearInterval(timer); while (busy) await new Promise(resolve => setTimeout(resolve, 10)); }
  } finally { configureClinicWriter(undefined); await db.close(); }
});
