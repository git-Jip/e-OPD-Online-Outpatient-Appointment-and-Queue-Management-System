import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createCloudTestDatabase } from "./support/lan-cloud-database.js";
import { accessFixture } from "./support/lan-access-fixtures.js";
import { assertWriterCoverageCatalog, qualifyWriterCoverage, WRITER_COVERAGE_HASH } from "../../src/clinic-outage/writerCoverage.js";
import { createScopeActivation } from "../../src/clinic-outage/activation.js";
import { withPreparationBarrier } from "../../src/clinic-outage/barrier.js";

test("coverage checks actual trigger/function catalog and rejects migration credentials; activation needs fresh barrier provenance", async t => {
  const db = await createCloudTestDatabase();
  try {
    const f = await accessFixture(db);
    const initial = await db.prisma.lanClinicScope.findUnique({ where: { id: f.scopeId } });
    await db.prisma.appointment.update({ where: { id: f.ids.appointment }, data: { appointmentDate: initial.clinicDate } });
    for (const name of ["20261021180000_lan_domain_fences", "20261021190000_lan_gateway_evidence", "20261022030000_lan_clinical_application", "20261022040000_lan_financial_application", "20261022050000_lan_handover", "20261022060000_lan_provider_review"]) {
      await db.client.query(await readFile(new URL(`../../prisma/migrations/${name}/migration.sql`, import.meta.url), "utf8"));
    }
    let actual;
    const capture = { async $queryRawUnsafe(...args) { const result = await db.prisma.$queryRawUnsafe(...args); actual = result[0].catalog; return result; } };
    await assert.rejects(qualifyWriterCoverage(capture), error => error.coverageFailures.includes("restricted-runtime-role"));
    // Structural positive is deliberately separate from runtime-role qualification.
    const catalog = structuredClone(actual);
    catalog.role = { effective: "synthetic_runtime", session: "synthetic_runtime", unsafe: false, owns: false, create: false, truncate: false, replicationBypass: false };
    assert.equal(assertWriterCoverageCatalog(catalog), WRITER_COVERAGE_HASH);
    for (const field of ["unsafe", "owns", "create", "truncate", "replicationBypass"]) {
      assert.throws(() => assertWriterCoverageCatalog({ ...catalog, role: { ...catalog.role, [field]: true } }), /not qualified/);
    }
    const disabled = structuredClone(catalog); disabled.triggers.find(row => row.table === "Payment" && row.name === "LanFence_row").enabled = "D";
    assert.throws(() => assertWriterCoverageCatalog(disabled), /not qualified/);
    const immediate = structuredClone(catalog); immediate.triggers.find(row => row.name === "LanIntent_terminal").initiallyDeferred = false;
    assert.throws(() => assertWriterCoverageCatalog(immediate), /not qualified/);
    const unsafeFunction = structuredClone(catalog); unsafeFunction.functions.find(row => row.name === "LanFence_shared").config = [];
    assert.throws(() => assertWriterCoverageCatalog(unsafeFunction), /not qualified/);
    await db.client.query('ALTER TABLE "Payment" DISABLE TRIGGER "LanFence_row"');
    await assert.rejects(qualifyWriterCoverage(db.prisma), error => error.coverageFailures.includes("trigger:Payment:LanFence_row"));
    await db.client.query('ALTER TABLE "Payment" ENABLE TRIGGER "LanFence_row"');
    const activate = createScopeActivation({ qualify: async () => WRITER_COVERAGE_HASH }); // Test-only catalog seam; production uses actual qualifier.
    const scope = await db.prisma.lanClinicScope.findUnique({ where: { id: f.scopeId } });
    await assert.rejects(db.prisma.$transaction(tx => activate(tx, scope)), /Exclusive preparation barrier/);
    await withPreparationBarrier(db.url, tx => activate(tx, scope));
    const fence = await db.prisma.lanScopeFence.findUnique({ where: { scopeId: scope.id } });
    assert.equal(fence.coverageHash, WRITER_COVERAGE_HASH);
    assert.equal((await db.prisma.lanClinicScope.findUnique({ where: { id: scope.id } })).state, "CLOUD");
    await withPreparationBarrier(db.url, tx => activate(tx, { ...scope, state: "CLOUD" }));
    assert.equal(+(await db.prisma.lanScopeFence.findUnique({ where: { scopeId: scope.id } })).protectedAt, +fence.protectedAt);
    await assert.rejects(db.prisma.appointment.update({ where: { id: f.ids.appointment }, data: { diagnosis: "unadmitted" } }), /CLINIC_SCOPE_PAUSED/);
    await db.prisma.lanClinicScope.update({ where: { id: scope.id }, data: { state: "LOCAL" } });
    await assert.rejects(withPreparationBarrier(db.url, async tx => {
      const latest = await tx.lanClinicScope.findUnique({ where: { id: scope.id } });
      // Actual preparation entry rejects LOCAL before activation; activation also must.
      await activate(tx, latest);
    }), /ownership cannot be prepared/);
    const [{ allowed }] = await db.prisma.$queryRaw`SELECT rolcreaterole OR rolsuper AS allowed FROM pg_roles WHERE rolname=current_user`;
    if (!allowed) t.diagnostic("Real restricted-role positive remains unqualified: disposable database owner cannot create the dedicated role.");
  } finally { await db.close(); }
});
