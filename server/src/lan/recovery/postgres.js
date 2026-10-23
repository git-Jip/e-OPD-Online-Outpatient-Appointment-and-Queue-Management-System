import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import { once } from "node:events";
import { localDatabaseUrl } from "../databaseUrl.js";

export function recoveryDatabaseUrl(value) {
  const url = new URL(localDatabaseUrl(value));
  if (!/^\/eopd_lan_test_[a-f0-9]{32}$/.test(url.pathname)) {
    throw new Error("Recovery requires an isolated disposable eopd_lan_test_* database.");
  }
  return url.href;
}

export async function postgresTool(name) {
  const explicit = process.env[`PG_${name === "psql" ? "PSQL" : name.replace("pg_", "").toUpperCase()}_PATH`];
  if (explicit) return explicit;
  const bundled = `C:\\Program Files\\PostgreSQL\\17\\bin\\${name}.exe`;
  if (process.platform === "win32") {
    try { await access(bundled); return bundled; } catch { /* Try PATH. */ }
  }
  return name;
}

function connection(value) {
  const url = new URL(localDatabaseUrl(value));
  return { args: ["--host", url.hostname.replace(/^\[|\]$/g, ""), "--port", url.port || "5432",
    "--username", decodeURIComponent(url.username), "--dbname", decodeURIComponent(url.pathname.slice(1))],
  env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith("PG"))),
    PGPASSWORD: decodeURIComponent(url.password), PGOPTIONS: "-c timezone=UTC", PGAPPNAME: "eopd-lan-recovery", PGCONNECT_TIMEOUT: "5" } };
}

async function processRun(name, args, env, input) {
  const child = spawn(await postgresTool(name), args, { env, windowsHide: true, stdio: ["pipe", "ignore", "pipe"] });
  child.stderr.resume(); // Do not expose paths, credentials or database data in diagnostics.
  const timer = setTimeout(() => child.kill(), 10 * 60 * 1000);
  const finished = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", code => code === 0 ? resolve() : reject(new Error("LAN recovery PostgreSQL operation failed.")));
  });
  finished.catch(() => {});
  child.stdin.on("error", () => {});
  try {
    if (input) for await (const chunk of input) {
      if (!child.stdin.write(chunk)) await Promise.race([once(child.stdin, "drain"), finished]);
    }
    child.stdin.end();
    await finished;
  } catch { child.kill(); await finished.catch(() => {}); throw new Error("LAN recovery PostgreSQL operation failed."); }
  finally { clearTimeout(timer); }
}

export async function dumpDatabase(url, file, snapshot) {
  const config = connection(url);
  await processRun("pg_dump", [...config.args, "--format=custom", "--no-owner", "--no-privileges", "--schema=public",
    "--snapshot", snapshot, "--file", file], config.env);
}

// The schema rename and quarantine execute inside the restore transaction.
// Normal LAN runtime cannot open this database: public.LocalScope never exists.
const quarantine = `
ALTER SCHEMA public RENAME TO lan_recovery;
CREATE FUNCTION lan_recovery.recovery_read_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Isolated recovery is read-only; ownership has not been promoted'; END $$;
DO $$ DECLARE item record; BEGIN
  FOR item IN SELECT tablename FROM pg_tables WHERE schemaname = 'lan_recovery' LOOP
    EXECUTE format('CREATE TRIGGER recovery_quarantine BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON lan_recovery.%I FOR EACH STATEMENT EXECUTE FUNCTION lan_recovery.recovery_read_only()', item.tablename);
  END LOOP;
END $$;
`;

export async function restoreDatabase(url, file) {
  const config = connection(recoveryDatabaseUrl(url));
  const source = spawn(await postgresTool("pg_restore"), ["--no-owner", "--no-privileges", "--file=-", file],
    { env: config.env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  source.stderr.resume();
  const sourceFinished = new Promise((resolve, reject) => {
    source.once("error", reject);
    source.once("close", code => code === 0 ? resolve() : reject(new Error("LAN recovery archive is invalid.")));
  });
  sourceFinished.catch(() => {});
  const sourceTimeout = setTimeout(() => source.kill(), 10 * 60 * 1000);
  async function* sql() {
    yield "DROP SCHEMA public;\n";
    for await (const chunk of source.stdout) yield chunk;
    await sourceFinished;
    yield quarantine;
  }
  try { await processRun("psql", [...config.args, "--no-psqlrc", "--set=ON_ERROR_STOP=1", "--single-transaction", "--file=-"], config.env, sql()); }
  finally { clearTimeout(sourceTimeout); source.kill(); await sourceFinished.catch(() => {}); }
}
