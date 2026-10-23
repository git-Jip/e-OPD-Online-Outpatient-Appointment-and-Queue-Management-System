import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { mkdtemp, readFile, writeFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

const serverRoot = fileURLToPath(new URL("../../../", import.meta.url));
const migrationsRoot = new URL("../../../prisma/migrations/", import.meta.url);
export const lanMigrations = ["20261021100000_lan_cloud_authority", "20261021110000_lan_cloud_checkpoints", "20261021120000_lan_sync_evidence", "20261021140000_lan_daily_access", "20261021150000_lan_prepared_snapshots", "20261021160000_lan_write_intents", "20261021170000_lan_writer_barrier", "20261021200000_lan_restore_guard", "20261022010000_lan_sync_transport_bounds", "20261022020000_lan_registration_application", "20261022030000_lan_clinical_application", "20261022040000_lan_financial_application", "20261022050000_lan_handover", "20261022060000_lan_provider_review"];

export async function localTestAdminUrl(value) {
  if (!value) throw new Error("Set LAN_TEST_ADMIN_URL or a local DATABASE_URL for disposable LAN tests.");
  const url = new URL(value);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const invalidOptions = [...url.searchParams].some(([key, val]) => key !== "schema" || val !== "public");
  if (!["postgres:", "postgresql:"].includes(url.protocol) || invalidOptions || url.hash ||
      !(host === "localhost" || host === "::1" || /^127(?:\.\d{1,3}){3}$/.test(host))) {
    throw new Error("LAN tests require a literal loopback/localhost PostgreSQL URL without query options.");
  }
  const addresses = await lookup(host, { all: true });
  if (!addresses.length || addresses.some(({ address }) => address !== "::1" && !address.startsWith("127."))) {
    throw new Error("LAN test host did not resolve exclusively to loopback.");
  }
  url.hostname = addresses.find(({ family }) => family === 4)?.address ?? "[::1]";
  url.search = "";
  url.pathname = "/postgres"; // Never connect to the configured clinic database.
  return url;
}

export async function createLanTestDatabase() {
  const adminUrl = await localTestAdminUrl(process.env.LAN_TEST_ADMIN_URL ?? process.env.DATABASE_URL);
  const databaseName = `eopd_lan_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Client({ connectionString: adminUrl.href, connectionTimeoutMillis: 15000 });
  await admin.connect();
  let client;
  let created = false;
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    created = true;
    const url = new URL(adminUrl);
    url.pathname = `/${databaseName}`;
    client = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 15000 });
    await client.connect();
    if ((await client.query("SELECT current_database() AS name")).rows[0].name !== databaseName) {
      throw new Error("Disposable database identity mismatch.");
    }
    return { client, url: url.href, name: databaseName, async close() {
      await client.end();
      if (!/^eopd_lan_test_[a-f0-9]{32}$/.test(databaseName)) throw new Error("Invalid owned test database name.");
      await admin.query(`DROP DATABASE "${databaseName}"`);
      await admin.end();
    } };
  } catch (error) {
    await client?.end();
    if (created) await admin.query(`DROP DATABASE "${databaseName}"`);
    await admin.end();
    throw error;
  }
}

// Reconstruct the pre-LAN datamodel without copying or changing old migrations.
// This validates new migrations against the legacy schema, not old migration history.
let cachedBaseline, cachedBaselineSql;
export async function installLegacySchema(client) {
  const schema = await readFile(new URL("../../../prisma/schema.prisma", import.meta.url), "utf8");
  const base = schema.split("// Shared LAN cloud foundations")[0]
    .replace(/^\s+lan(?:Scopes|Preparations|Reviews|ProviderReviews|ProviderResolutions)\s+Lan\w+\[\]\s*$/gm, "")
    .replace(/^\s+lanCashSettlement\s+LanCashSettlement\?\s*$/gm, "");
  // Every scenario still creates a fresh database and applies all its SQL.
  // Reuse only Prisma's deterministic schema-to-SQL compilation in this worker.
  if (base === cachedBaseline) { await client.query(cachedBaselineSql); return; }
  const directory = await mkdtemp(join(tmpdir(), "eopd-lan-schema-"));
  const path = join(directory, "baseline.prisma");
  try {
    await writeFile(path, base);
    const sql = execFileSync(process.execPath, [join(serverRoot, "node_modules/prisma/build/index.js"),
      "migrate", "diff", "--from-empty", "--to-schema", path, "--script"],
    { cwd: serverRoot, encoding: "utf8", maxBuffer: 8 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
    cachedBaseline = base; cachedBaselineSql = sql;
    await client.query(sql);
  } finally { await unlink(path).catch(() => {}); await rmdir(directory); }
}

export async function applyLanMigrations(client, names = lanMigrations.filter(name => name < "20261022030000_lan_clinical_application")) {
  for (const name of names) {
    if (!lanMigrations.includes(name)) throw new Error("Unknown test migration.");
    await client.query(await readFile(new URL(`${name}/migration.sql`, migrationsRoot), "utf8"));
  }
}
