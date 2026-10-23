import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createLocalClient } from "../../../src/lan/client.js";
import { createLanTestDatabase } from "./lan-test-database.js";
import { insert } from "./lan-fixtures.js";

export async function createLocalTestDatabase() {
  const db = await createLanTestDatabase();
  try {
    for (const name of ["20261021130000_local_journal", "20261021141000_local_daily_access", "20261021151000_local_prepared_snapshots", "20261021161000_local_ownership", "20261021210000_local_shared_queue", "20261021220000_local_diagnosis_completion", "20261021230000_local_registration_drafts", "20261022000000_local_consultation_billing_cash", "20261022000500_local_bill_source_guard", "20261022051000_local_handover"]) {
      await db.client.query(await readFile(new URL(`../../../prisma/lan/migrations/${name}/migration.sql`, import.meta.url), "utf8"));
    }
    await db.client.query(`ALTER DATABASE "${db.name}" SET timezone = 'Asia/Manila'`);
    const prisma = createLocalClient(db.url);
    return { ...db, prisma, async close() { await prisma.$disconnect(); await db.close(); } };
  } catch (error) { await db.client.query("ROLLBACK"); await db.close(); throw error; }
}

export async function localFixture(client) {
  const scopeId = randomUUID(), grantId = randomUUID();
  const preparedAt = new Date(), clinicDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(preparedAt);
  const dayEnd = new Date(`${clinicDate}T23:59:59.999+08:00`);
  const expiresAt = new Date(Math.min(+preparedAt + 3600000, +dayEnd));
  await insert(client, "LocalScope", { id: scopeId, serverId: randomUUID(), doctorId: randomUUID(), clinicDate,
    epoch: "1", state: "LOCAL", manifestHash: "a".repeat(64), keyId: "synthetic-key", preparedAt, expiresAt });
  await insert(client, "LocalGrant", { id: grantId, scopeId, epoch: "1", userId: randomUUID(), deviceId: randomUUID(),
    roleCode: "DOCTOR", capability: Buffer.from("synthetic-not-a-valid-signed-capability"), expiresAt });
  return { scopeId, grantId, preparedAt, expiresAt };
}
