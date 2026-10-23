import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { createTestDatabase, localTestAdminUrl } from "./support/test-database.js";

const migrationRoot = new URL("../../prisma/migrations/20261023010000_retire_operational_offline/", import.meta.url);
const forward = await readFile(new URL("migration.sql", migrationRoot), "utf8");
const rollback = await readFile(new URL("rollback.sql", migrationRoot), "utf8");
const ordinary = [
  "User", "PatientProfile", "DoctorProfile", "DoctorSecretaryProfile", "StaffProfile",
  "Role", "Permission", "RolePermission", "UserMfaFactor", "UserMfaSession",
  "DoctorSchedule", "ScheduleException", "Appointment", "QueueSession", "QueueEntry",
  "PriorityRequest", "MedicalRequest", "Payment", "PaymentCheckoutSession", "PaymentLineItem",
  "PaymentDiscount", "DoctorServicePriceRule", "ServicePriceRule", "DiscountRule", "ArchiveRecord",
];
const archives = [
  "OfflineDevice", "OfflineVaultRecoveryEnvelope", "OfflineAccessGrant", "OfflineQueueClaim",
  "OfflineAuthorityChallenge", "OfflineGrantActivation", "OfflineActionReceipt", "OfflineApplicationWork",
  "OfflinePatientRegistrationDraft", "OfflineConsultationHistory", "OfflineHistoryDiagnosisNote",
  "OfflineDiagnosisDraft", "OfflineBillDraft", "OfflineCashCapture", "LanServer", "LanClinicScope",
  "LanPreparation", "LanCloudCheckpoint", "LanOperationReceipt", "LanEpochSeal", "LanHandover",
  "LanApplicationWork", "LanReviewOutcome", "LanApplicationMapping", "LanReconciliationWrite",
  "LanCashSettlement", "LanPreparationAccess", "LanPreparedSnapshot", "LanScopeFence", "LanWriteIntent",
  "LanFenceDeployment", "LanGatewayEvidence", "LanGatewayApplication", "LanProviderResolution",
];
const barriers = ["LanFence_shared", "LanFence_bump", "LanFence_restore_begin", "LanFence_restore_end"];
const guardNames = ["LanFence_statement", "LanFence_row", "LanFence_no_truncate"];
const quote = name => `"${name.replaceAll('"', '""')}"`;

async function catalog(client) {
  const triggers = (await client.query(`SELECT t.oid, c.relname AS table_name, t.tgname AS name,
    t.tgenabled AS enabled, pg_get_triggerdef(t.oid, true) AS definition
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND NOT t.tgisinternal ORDER BY c.relname,t.tgname`)).rows;
  const functions = (await client.query(`SELECT p.oid,p.proname AS name,p.proowner,p.proacl,
    pg_get_functiondef(p.oid) AS definition FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname=ANY($1::text[]) ORDER BY p.proname`, [barriers])).rows;
  const seals = (await client.query(`SELECT to_regprocedure('public."OperationalOfflineArchive_reject"()')::text AS function`)).rows;
  return { triggers, functions, seals };
}

async function snapshot(client) {
  const tables = (await client.query(`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`)).rows;
  return (await client.query(tables.map(({ tablename }) => `SELECT '${tablename.replaceAll("'", "''")}' AS name,
    COALESCE(jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text),'[]'::jsonb) AS rows FROM public.${quote(tablename)} r`).join(" UNION ALL "))).rows;
}

async function insert(client, table, row) {
  const keys = Object.keys(row);
  await client.query(`INSERT INTO public.${quote(table)} (${keys.map(quote).join(",")})
    VALUES (${keys.map((_, index) => `$${index + 1}`).join(",")})`, keys.map(key => row[key]));
}

// Only an owned disposable database is used. Historical authority rows are
// seeded under the local superuser's replica mode, bypassing lifecycle/FK
// triggers to arrange old terminal states without reviving any retired runtime.
// SQL CHECK constraints remain active. Test assertions run in origin mode;
// archive seals are also checked in replica mode because they must be ALWAYS.
async function fixtureChange(client, change) {
  await client.query("BEGIN; SET LOCAL session_replication_role=replica");
  try { await change(); await client.query("COMMIT"); }
  catch (error) { await client.query("ROLLBACK"); throw error; }
}

async function seed(client) {
  assert.equal((await client.query("SHOW is_superuser")).rows[0].is_superuser, "on",
    "This disposable historical-state fixture requires a local PostgreSQL superuser.");
  const ids = Object.fromEntries(["patientUser", "doctorUser", "patient", "doctor", "visit", "session", "queue", "payment",
    "device", "installation", "recovery", "vault", "grant", "preparation", "claim", "offlineReceipt", "server", "scope",
    "lanPreparation", "lanReceipt", "handover", "evidence", "intent"].map(name => [name, randomUUID()]));
  const hash = "a".repeat(64), old = "2020-01-01T00:00:00.000Z", expires = "2020-01-01T01:00:00.000Z";
  const role = async code => (await client.query('SELECT id FROM "Role" WHERE code=$1', [code])).rows[0].id;
  await fixtureChange(client, async () => {
    for (const [user, code] of [["patientUser", "PATIENT"], ["doctorUser", "DOCTOR"]]) {
      await insert(client, "User", { id: ids[user], roleId: await role(code), email: `${user}@retirement.invalid`,
        firebaseUid: `supabase:${ids[user]}`, termsAcceptedAt: old, termsVersion: "retirement-fixture", updatedAt: old });
    }
    await insert(client, "PatientProfile", { id: ids.patient, userId: ids.patientUser, firstName: "Retained", lastName: "Patient",
      contactNumber: "09171234567", addressLine: "Synthetic fixture", dateOfBirth: "1990-01-01", updatedAt: old });
    await insert(client, "DoctorProfile", { id: ids.doctor, userId: ids.doctorUser, firstName: "Retained", lastName: "Doctor",
      contactNumber: "09171234568", licenseNumber: "FIXTURE-ONLY", specialization: "General Medicine", updatedAt: old });
    await insert(client, "Appointment", { id: ids.visit, patientId: ids.patient, doctorId: ids.doctor, appointmentDate: "2020-01-01",
      startTime: "08:00", endTime: "08:30", reasonForVisit: "Synthetic visit", diagnosis: "Retained diagnosis",
      source: "WALK_IN", status: "COMPLETED", bookedById: ids.doctorUser, updatedAt: old });
    await insert(client, "QueueSession", { id: ids.session, doctorId: ids.doctor, queueDate: "2020-01-01",
      openedById: ids.doctorUser, status: "CLOSED", updatedAt: old });
    await insert(client, "QueueEntry", { id: ids.queue, queueSessionId: ids.session, appointmentId: ids.visit,
      patientId: ids.patient, queueNumber: 1, createdById: ids.doctorUser, status: "COMPLETED", updatedAt: old });
    await insert(client, "Payment", { id: ids.payment, appointmentId: ids.visit, subtotal: "125.50", amountDue: "125.50",
      amountPaid: "125.50", method: "CASH", status: "VERIFIED", isPosted: true, recordedById: ids.doctorUser,
      verifiedById: ids.doctorUser, verifiedAt: old, updatedAt: old });
    await insert(client, "OfflineDevice", { id: ids.device, installationId: ids.installation, ownerUserId: ids.doctorUser,
      publicKeyId: "fixture-key", publicKey: {}, createdAt: old });
    await insert(client, "OfflineVaultRecoveryEnvelope", { id: ids.recovery, deviceId: ids.device, ownerUserId: ids.doctorUser,
      vaultId: ids.vault, recoveryKeyId: "fixture-recovery", encryptedKeyEnvelope: "e".repeat(80), createdAt: old });
    await insert(client, "OfflineAccessGrant", { id: ids.grant, preparationId: ids.preparation, deviceId: ids.device,
      ownerUserId: ids.doctorUser, vaultId: ids.vault, recoveryEnvelopeId: ids.recovery, roleCode: "DOCTOR_SECRETARY",
      doctorId: ids.doctor, queueSessionId: ids.session, clinicDate: "2020-01-01", allowedActionKinds: ["queue.history"],
      scope: {}, manifestHash: hash, signingKeyId: "fixture-key", issuedAt: old, activatedAt: old, expiresAt: expires });
    await insert(client, "OfflineQueueClaim", { id: ids.claim, grantId: ids.grant, deviceId: ids.device,
      ownerUserId: ids.doctorUser, queueSessionId: ids.session, doctorId: ids.doctor, clinicDate: "2020-01-01",
      acquiredAt: old, expiresAt: expires, releasedAt: expires, releaseReason: "EXPIRED" });
    await insert(client, "OfflineActionReceipt", { id: ids.offlineReceipt, actionId: randomUUID(), deviceId: ids.device,
      ownerUserId: ids.doctorUser, grantId: ids.grant, kind: "queue.history", payloadHash: hash, capturedAt: old,
      receivedAt: old, updatedAt: old, state: "APPLIED", appliedAt: old, canonicalAppointmentId: ids.visit });
    await insert(client, "OfflineApplicationWork", { rootReceiptId: ids.offlineReceipt, receiptId: ids.offlineReceipt,
      wakeVersion: 1, processedVersion: 1, createdAt: old, updatedAt: old });
    await insert(client, "LanServer", { id: ids.server, installationId: randomUUID(), publicKeyId: "fixture-server", publicKey: {} });
    await insert(client, "LanClinicScope", { id: ids.scope, serverId: ids.server, doctorId: ids.doctor,
      clinicDate: "2020-01-01", state: "CLOUD" });
    await insert(client, "LanPreparation", { id: ids.lanPreparation, scopeId: ids.scope, serverId: ids.server, epoch: 1,
      userId: ids.doctorUser, deviceId: ids.device, roleCode: "DOCTOR", manifestHash: hash,
      checkpoint: 0, preparedAt: old, expiresAt: expires });
    await insert(client, "LanOperationReceipt", { id: ids.lanReceipt, serverId: ids.server, scopeId: ids.scope,
      epoch: 1, operationId: randomUUID(), preparationId: ids.lanPreparation, sequence: 1, payloadHash: hash,
      encryptedEnvelope: Buffer.alloc(28, 1), keyId: "fixture-encrypted", capturedAt: old });
    await insert(client, "LanApplicationWork", { receiptId: ids.lanReceipt, state: "APPLIED" });
    await insert(client, "LanHandover", { id: ids.handover, scopeId: ids.scope, serverId: ids.server, epoch: 1,
      newEpoch: 2, checkpoint: 1, finalSequence: 1, sealHash: hash, outcomeHash: hash, record: {},
      acceptedAt: old, acceptedProof: {}, acceptedXid: "1" });
    await insert(client, "LanGatewayEvidence", { id: ids.evidence, sourceKind: "WEBHOOK", sourceId: hash, contentHash: hash,
      paymentId: ids.payment, scopeIds: JSON.stringify([ids.scope]), encryptedPayload: Buffer.alloc(29, 2), keyId: "fixture-encrypted" });
    await insert(client, "LanGatewayApplication", { evidenceId: ids.evidence, state: "APPLIED" });
    await insert(client, "LanWriteIntent", { id: ids.intent, scopeId: ids.scope, serverId: ids.server, epoch: 1,
      controlSequence: 1, checkpoint: 0, payloadHash: hash, state: "ABORTED", terminalAt: old });
  });
  return ids;
}

async function rejectsAtomically(client, sql, pattern) {
  const rows = await snapshot(client), definitions = await catalog(client);
  try { await assert.rejects(client.query(sql), pattern); }
  finally { await client.query("ROLLBACK"); }
  assert.deepEqual(await snapshot(client), rows, "Refusal must preserve every stored row.");
  assert.deepEqual(await catalog(client), definitions, "Refusal must preserve every guard/function.");
}

test("database URL guard rejects remote hosts and injected options before connecting", async () => {
  for (const value of [undefined, "https://127.0.0.1/db", "postgresql://remote.invalid/db",
    "postgresql://127.0.0.1.remote.invalid/db", "postgresql://10.0.0.1/db", "postgresql://[::ffff:127.0.0.1]/db",
    "postgresql://127.0.0.1/db?host=remote.invalid", "postgresql://localhost/db?options=-csearch_path%3Dhostile",
    "postgresql://localhost/db?schema=other", "postgresql://localhost/db#fragment"]) {
    await assert.rejects(localTestAdminUrl(value));
  }
  for (const host of ["127.0.0.1", "localhost", "[::1]"]) {
    const result = await localTestAdminUrl(`postgresql://fixture:unused@${host}:5432/clinic?schema=public`);
    assert.equal(result.pathname, "/postgres");
    assert.equal(result.search, "");
    assert.ok(["127.0.0.1", "[::1]"].includes(result.hostname));
  }
});

test("full historical SQL retirement preserves rows, refuses unsafe states, and restores exact enforcement", { timeout: 90000 }, async t => {
  const db = await createTestDatabase({ beforeRetirement: true });
  t.after(() => db.close());
  const client = db.client, ids = await seed(client);
  const originalRows = await snapshot(client), originalCatalog = await catalog(client);
  assert.equal(ordinary.length, 25);
  assert.equal(archives.length, 34);
  assert.equal(originalCatalog.triggers.filter(row => ordinary.includes(row.table_name) && guardNames.includes(row.name)).length, 75);
  assert.equal(originalCatalog.functions.length, 4);
  const actualArchives = (await client.query(`SELECT tablename FROM pg_tables WHERE schemaname='public'
    AND (tablename LIKE 'Offline%' OR tablename LIKE 'Lan%') ORDER BY tablename`)).rows.map(row => row.tablename);
  assert.deepEqual(actualArchives, [...archives].sort(), "All actual archive tables must be tested.");

  await t.test("unsafe authority, pending work, altered guards and maintenance fail atomically", async t => {
    const update = (table, fields, where, params = []) => () => client.query(`UPDATE ${quote(table)} SET ${fields} ${where}`, params);
    const cases = [
      ["retained CLOUD fence", () => insert(client, "LanScopeFence", { scopeId: ids.scope, serverId: ids.server, epoch: 1 }),
        () => client.query('DELETE FROM "LanScopeFence"')],
      ...["LOCAL", "RECONCILING", "HANDOVER", "PAUSED"].map(state => [`scope ${state}`,
        update("LanClinicScope", "state=$1", "", [state]), update("LanClinicScope", "state='CLOUD'", "")]),
      ...["RESERVED", "ACKNOWLEDGED"].map(state => [`intent ${state}`,
        update("LanWriteIntent", 'state=$1,"terminalAt"=NULL,"blockedAck"=\'{}\'', "", [state]),
        update("LanWriteIntent", 'state=\'ABORTED\',"terminalAt"=\'2020-01-01\',"blockedAck"=NULL', "")]),
      ["unexpired LAN preparation", update("LanPreparation", '"preparedAt"=clock_timestamp(),"expiresAt"=clock_timestamp()+interval \'1 hour\'', ""),
        update("LanPreparation", '"preparedAt"=\'2020-01-01\',"expiresAt"=\'2020-01-01 01:00Z\'', "")],
      ...["RECEIVED", "WAITING", "REVIEW"].map(state => [`receipt work ${state}`, update("LanApplicationWork", "state=$1", "", [state]),
        update("LanApplicationWork", "state='APPLIED'", "")]),
      ["receipt without application work", () => client.query('DELETE FROM "LanApplicationWork"'),
        () => insert(client, "LanApplicationWork", { receiptId: ids.lanReceipt, state: "APPLIED" })],
      ["unapplied gateway evidence", update("LanGatewayApplication", "state='REVIEW'", ""),
        update("LanGatewayApplication", "state='APPLIED'", "")],
      ["gateway evidence without application", () => client.query('DELETE FROM "LanGatewayApplication"'),
        () => insert(client, "LanGatewayApplication", { evidenceId: ids.evidence, state: "APPLIED" })],
      ...["acceptedAt", "acceptedProof", "acceptedXid"].map(field => [`handover missing ${field}`,
        update("LanHandover", `${quote(field)}=NULL`, ""), update("LanHandover", `${quote(field)}=$1`, "",
          [field === "acceptedAt" ? "2020-01-01" : field === "acceptedProof" ? {} : "1"])]),
      ["unexpired offline grant", update("OfflineAccessGrant", `"issuedAt"=clock_timestamp() AT TIME ZONE 'UTC',
        "activatedAt"=NULL,"clinicDate"=(clock_timestamp() AT TIME ZONE 'Asia/Manila')::date,
        "expiresAt"=LEAST((clock_timestamp() AT TIME ZONE 'UTC')+interval '1 hour',
          ((((clock_timestamp() AT TIME ZONE 'Asia/Manila')::date+1)::timestamp AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'UTC'))`, ""),
        update("OfflineAccessGrant", '"issuedAt"=\'2020-01-01\',"activatedAt"=\'2020-01-01\',"clinicDate"=\'2020-01-01\',"expiresAt"=\'2020-01-01 01:00\'', "")],
      ["unreleased offline queue claim", update("OfflineQueueClaim", '"releasedAt"=NULL,"releaseReason"=NULL', ""),
        update("OfflineQueueClaim", '"releasedAt"=\'2020-01-01 01:00\',"releaseReason"=\'EXPIRED\'', "")],
      ...["RECEIVED", "WAITING_DEPENDENCY", "NEEDS_REVIEW"].map(state => [`offline action ${state}`,
        update("OfflineActionReceipt", 'state=$1,"appliedAt"=NULL,"canonicalAppointmentId"=NULL,"reasonCode"=$2', "",
          [state, state === "RECEIVED" ? null : "FIXTURE_PENDING"]),
        update("OfflineActionReceipt", 'state=\'APPLIED\',"appliedAt"=\'2020-01-01\',"canonicalAppointmentId"=$1,"reasonCode"=NULL', "", [ids.visit])]),
      ["pending offline application work", update("OfflineApplicationWork", '"wakeVersion"=2', ""),
        update("OfflineApplicationWork", '"wakeVersion"=1', "")],
      ["active maintenance", update("LanFenceDeployment", 'maintenance=true,"maintenanceToken"=$1', "", [randomUUID()]),
        update("LanFenceDeployment", 'maintenance=false,"maintenanceToken"=NULL', "")],
      ["missing deployment generation", () => client.query('DELETE FROM "LanFenceDeployment"'),
        () => insert(client, "LanFenceDeployment", originalRows.find(row => row.name === "LanFenceDeployment").rows[0])],
      ["unexpected archive", () => client.query('CREATE TABLE "LanUnexpectedArchive" (id integer)'),
        () => client.query('DROP TABLE "LanUnexpectedArchive"')],
      ["disabled ordinary guard", () => client.query('ALTER TABLE "User" DISABLE TRIGGER "LanFence_row"'),
        () => client.query('ALTER TABLE "User" ENABLE TRIGGER "LanFence_row"')],
      ["missing barrier entry point", () => client.query('ALTER FUNCTION "LanFence_bump"() RENAME TO "retirement_fixture_displaced"'),
        () => client.query('ALTER FUNCTION "retirement_fixture_displaced"() RENAME TO "LanFence_bump"')],
    ];
    for (const [name, arrange, restore] of cases) {
      await t.test(name, async () => {
        // Restoring an immutable old terminal fixture is test preparation only.
        await fixtureChange(client, arrange);
        try { await rejectsAtomically(client, forward, /OFFLINE_RETIREMENT_UNSAFE/); }
        finally { await fixtureChange(client, restore); }
      });
    }
  });

  await t.test("a concurrent old ordinary writer causes a bounded atomic refusal", { timeout: 15000 }, async () => {
    const writer = new pg.Client({ connectionString: db.url });
    await writer.connect();
    try {
      await writer.query("BEGIN");
      await writer.query('UPDATE "User" SET "termsVersion"="termsVersion" WHERE id=$1', [ids.patientUser]);
      const start = Date.now();
      try { await assert.rejects(client.query(forward), error => error.code === "55P03"); }
      finally { await client.query("ROLLBACK"); await writer.query("ROLLBACK"); }
      assert.ok(Date.now() - start < 12000, "The migration must not wait indefinitely for old writers.");
      assert.deepEqual(await catalog(client), originalCatalog);
    } finally { await writer.end(); }
  });

  const beforeForward = await snapshot(client);
  await client.query(forward);
  await t.test("forward preserves every current row and all unrelated trigger definitions", async () => {
    assert.deepEqual(await snapshot(client), beforeForward);
    const retired = await catalog(client);
    const seals = retired.triggers.filter(row => row.name === "OperationalOfflineArchive_readonly");
    assert.equal(seals.length, 34);
    assert.ok(seals.every(row => row.enabled === "A"));
    assert.deepEqual(retired.triggers.filter(row => row.name !== "OperationalOfflineArchive_readonly"),
      originalCatalog.triggers.map(row => ordinary.includes(row.table_name) && guardNames.includes(row.name) ? { ...row, enabled: "D" } : row));
    for (const name of barriers) {
      const args = name.startsWith("LanFence_restore_") ? "NULL::uuid" : "";
      await assert.rejects(client.query(`SELECT public.${quote(name)}(${args})`), /OFFLINE_MODE_RETIRED/);
    }
  });

  await t.test("all 34 archives reject INSERT UPDATE DELETE TRUNCATE in origin and replica modes", async () => {
    const columns = (await client.query(`SELECT DISTINCT ON (table_name) table_name,column_name
      FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position`)).rows;
    for (const mode of ["origin", "replica"]) {
      await client.query(`SET session_replication_role=${mode}`);
      try {
        for (const table of archives) {
          const column = quote(columns.find(row => row.table_name === table).column_name);
          for (const sql of [`INSERT INTO ${quote(table)} DEFAULT VALUES`, `UPDATE ${quote(table)} SET ${column}=${column}`,
            `DELETE FROM ${quote(table)}`, `TRUNCATE TABLE ${quote(table)} CASCADE`]) {
            await assert.rejects(client.query(sql), error => error.code === "23514" && /OFFLINE_MODE_RETIRED/.test(error.message), `${mode}: ${sql}`);
          }
        }
      } finally { await client.query("SET session_replication_role=origin"); }
    }
    assert.deepEqual(await snapshot(client), beforeForward);
  });

  await t.test("ordinary writes bypass retired admission while foreign keys still enforce integrity", async () => {
    await client.query("BEGIN");
    try {
      const columns = (await client.query(`SELECT DISTINCT ON (table_name) table_name,column_name
        FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name,ordinal_position`)).rows;
      for (const table of ordinary) {
        const column = quote(columns.find(row => row.table_name === table).column_name);
        await client.query(`UPDATE ${quote(table)} SET ${column}=${column} WHERE false`);
      }
      await client.query('UPDATE "Appointment" SET diagnosis=$1 WHERE id=$2', ["Online diagnosis remains writable", ids.visit]);
      await client.query('UPDATE "Payment" SET "amountPaid"=100.25 WHERE id=$1', [ids.payment]);
      await client.query('UPDATE "QueueEntry" SET status=\'WAITING\' WHERE id=$1', [ids.queue]);
      const roleId = randomUUID();
      await insert(client, "Role", { id: roleId, code: "DOCTOR", name: "Duplicate should fail", updatedAt: new Date() })
        .then(() => assert.fail("Role unique constraint unexpectedly disappeared"), error => assert.equal(error.code, "23505"));
    } finally { await client.query("ROLLBACK"); }
    // Use a separate statement after rollback, so the FK assertion is not hidden
    // by PostgreSQL's transaction-aborted state from the expected unique error.
    await assert.rejects(client.query('UPDATE "Appointment" SET "patientId"=$1 WHERE id=$2', [randomUUID(), ids.visit]),
      error => error.code === "23503");
    assert.deepEqual(await snapshot(client), beforeForward);
  });

  await t.test("rollback restores the exact 75 guards and four original function definitions; reapply preserves rows", async () => {
    await client.query(rollback);
    assert.deepEqual(await snapshot(client), beforeForward);
    assert.deepEqual(await catalog(client), originalCatalog);
    await client.query('UPDATE "User" SET "termsVersion"="termsVersion" WHERE id=$1', [ids.patientUser]);
    await client.query(forward);
    assert.deepEqual(await snapshot(client), beforeForward);
    assert.equal((await catalog(client)).triggers.filter(row => row.name === "OperationalOfflineArchive_readonly").length, 34);
  });
});

test("default disposable helper installs every historical migration including retirement", async t => {
  const db = await createTestDatabase();
  t.after(() => db.close());
  assert.equal((await db.client.query(`SELECT count(*)::int AS count FROM pg_trigger
    WHERE tgname='OperationalOfflineArchive_readonly' AND tgenabled='A'`)).rows[0].count, 34);
});
