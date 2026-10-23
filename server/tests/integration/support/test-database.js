import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const migrationsRoot = new URL("../../../prisma/migrations/", import.meta.url);
const retirement = "20261023010000_retire_operational_offline";

export async function localTestAdminUrl(value) {
  if (!value) throw new Error("Set TEST_DATABASE_ADMIN_URL or a local DATABASE_URL for disposable tests.");
  const url = new URL(value);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const invalidOptions = [...url.searchParams].some(([key, val]) => key !== "schema" || val !== "public");
  if (!["postgres:", "postgresql:"].includes(url.protocol) || invalidOptions || url.hash ||
      !(host === "localhost" || host === "::1" || /^127(?:\.\d{1,3}){3}$/.test(host))) {
    throw new Error("Disposable tests require a loopback/localhost PostgreSQL URL without query options.");
  }
  const addresses = await lookup(host, { all: true });
  if (!addresses.length || addresses.some(({ address }) => address !== "::1" && !address.startsWith("127."))) {
    throw new Error("Disposable test host did not resolve exclusively to loopback.");
  }
  url.hostname = addresses.find(({ family }) => family === 4)?.address ?? "[::1]";
  url.search = "";
  url.pathname = "/postgres"; // Never connect to the configured clinic database.
  return url;
}

// Read the actual history, including its SQL-only guards; never synthesize a
// baseline from the current Prisma schema or skip an inconvenient migration.
// Separate top-level statements because historical enum additions require an
// autocommit before their first use. Explicit migration transactions stay intact.
function statements(sql) {
  const result = [];
  let start = 0, mode = null, depth = 0;
  for (let i = 0; i < sql.length; i++) {
    const char = sql[i], next = sql[i + 1];
    if (mode === "line") { if (char === "\n") mode = null; continue; }
    if (mode === "block") {
      if (char === "/" && next === "*") { depth++; i++; }
      else if (char === "*" && next === "/") { if (--depth === 0) mode = null; i++; }
      continue;
    }
    if (mode === "'" || mode === '"') {
      if (char === mode) { if (next === mode) i++; else mode = null; }
      continue;
    }
    if (mode) {
      if (sql.startsWith(mode, i)) { i += mode.length - 1; mode = null; }
      continue;
    }
    if (char === "-" && next === "-") { mode = "line"; i++; }
    else if (char === "/" && next === "*") { mode = "block"; depth = 1; i++; }
    else if (char === "'" || char === '"') mode = char;
    else if (char === "$") {
      const tag = sql.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/)?.[0];
      if (tag) { mode = tag; i += tag.length - 1; }
    } else if (char === ";") { result.push(sql.slice(start, i + 1)); start = i + 1; }
  }
  if (mode && mode !== "line") throw new Error("Unterminated SQL migration literal or comment.");
  if (sql.slice(start).trim()) result.push(sql.slice(start));
  return result;
}

async function installMigrations(client, beforeRetirement) {
  const entries = await readdir(migrationsRoot, { withFileTypes: true });
  const names = entries.filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  if (!names.includes(retirement)) throw new Error("The retirement migration is missing.");
  for (const name of names) {
    if (beforeRetirement && name >= retirement) break;
    try {
      for (const statement of statements(await readFile(new URL(`${name}/migration.sql`, migrationsRoot), "utf8"))) {
        await client.query(statement);
      }
    } catch (error) {
      throw new Error(`Historical migration failed: ${name}: ${error.message}`, { cause: error });
    }
  }
}

export async function createTestDatabase({ beforeRetirement = false } = {}) {
  const adminUrl = await localTestAdminUrl(process.env.TEST_DATABASE_ADMIN_URL ?? process.env.DATABASE_URL);
  const name = `eopd_test_${randomUUID().replaceAll("-", "")}`;
  const admin = new pg.Client({ connectionString: adminUrl.href, connectionTimeoutMillis: 15000 });
  let client;
  let created = false;
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    const failures = [];
    try {
      await client?.end();
    } catch (error) { failures.push(error); }
    try {
      if (created) {
        if (!/^eopd_test_[a-f0-9]{32}$/.test(name)) throw new Error("Invalid owned disposable database name.");
        await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      }
    } catch (error) { failures.push(error); }
    try { await admin.end(); } catch (error) { failures.push(error); }
    if (failures.length) throw new AggregateError(failures, "Disposable database cleanup failed.", { cause: failures[0] });
  }
  try {
    await admin.connect();
    await admin.query(`CREATE DATABASE "${name}"`);
    created = true;
    const url = new URL(adminUrl);
    url.pathname = `/${name}`;
    client = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 15000 });
    await client.connect();
    if ((await client.query("SELECT current_database() AS name")).rows[0].name !== name) {
      throw new Error("Disposable database identity mismatch.");
    }
    await installMigrations(client, beforeRetirement);
    return { client, url: url.href, name, close };
  } catch (error) {
    await client?.query("ROLLBACK").catch(() => {});
    try { await close(); } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], "Disposable database setup and cleanup failed.", { cause: cleanupError });
    }
    throw error;
  }
}
