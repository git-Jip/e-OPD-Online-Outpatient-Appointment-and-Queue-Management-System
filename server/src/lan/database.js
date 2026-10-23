import pg from "pg";
import { createLocalClient } from "./client.js";
import { localDatabaseUrl } from "./databaseUrl.js";

export async function openLocalDatabase(url, onLoss) {
  const connectionString = localDatabaseUrl(url);
  const lease = new pg.Client({ connectionString, application_name: "eopd-lan-foundation",
    connectionTimeoutMillis: 3000, query_timeout: 3000, options: "-c timezone=UTC" });
  let alive = true, closing = false, timer, prisma;
  const lost = () => {
    if (!closing && alive) { alive = false; onLoss(); }
  };
  lease.on("error", lost);
  lease.on("end", lost);
  const probe = async () => {
    if (!alive) throw new Error("Local database lock lost.");
    try { await lease.query("SELECT 1"); } catch (error) { lost(); throw error; }
  };
  const close = async () => {
    closing = true; alive = false; clearInterval(timer);
    try { await prisma?.$disconnect(); } finally { await lease.end().catch(() => {}); }
  };
  try {
    await lease.connect();
    const lock = await lease.query("SELECT pg_try_advisory_lock(1818324556, 1) AS acquired");
    if (!lock.rows[0].acquired) throw new Error("Another LAN process already owns this local database.");
    const schema = await lease.query(`SELECT to_regclass('"LocalScope"') AS scope,
      to_regclass('"LocalOperation"') AS journal, to_regclass('"LocalSyncAck"') AS ack,
      to_regclass('"Appointment"') AS cloud`);
    if (!schema.rows[0].scope || !schema.rows[0].journal || !schema.rows[0].ack || schema.rows[0].cloud) {
      throw new Error("LAN-only schema is missing or mixed with cloud tables; run explicit LAN migrations.");
    }
    await lease.query('SELECT "protocolVersion", "snapshotVersion", "journalSequence" FROM "LocalScope" LIMIT 0');
    prisma = createLocalClient(connectionString);
    await prisma.$connect();
    if (!alive) throw new Error("Local database lock lost during startup.");
    timer = setInterval(() => { void probe().catch(() => {}); }, 1000);
    timer.unref();
    return { prisma, probe, isAlive: () => alive, close };
  } catch (error) { await close(); throw error; }
}
