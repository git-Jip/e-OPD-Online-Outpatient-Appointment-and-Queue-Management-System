import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
const certificate = fileURLToPath(new URL("../../certs/supabase-root-2021.crt", import.meta.url));

export function hospitalBackupConnection(databaseUrl, { allowRemote = false, supabaseUrl } = {}) {
  let url;
  try { url = new URL(databaseUrl); } catch { throw new Error("The backup database URL is invalid."); }
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.pathname.length <= 1 || url.hash) {
    throw new Error("The backup database URL is invalid.");
  }
  let password;
  let username;
  try {
    password = decodeURIComponent(url.password);
    username = decodeURIComponent(url.username);
  } catch { throw new Error("The backup database credentials are invalid."); }
  if (localHosts.has(url.hostname)) {
    return {
      url, remote: false,
      clientOptions: { connectionString: url.toString(), connectionTimeoutMillis: 10_000 },
      pgEnvironment: { PGPASSWORD: password, PGSSLMODE: url.searchParams.get("sslmode") || "prefer" },
    };
  }
  if (!allowRemote) throw new Error("Remote hospital backups require the dedicated hospital backup worker.");
  let project;
  try { project = new URL(supabaseUrl); } catch { throw new Error("The backup worker needs its Supabase project URL."); }
  const reference = /^([a-z0-9]{20})\.supabase\.co$/.exec(project.hostname)?.[1];
  const direct = reference && url.hostname === "db." + reference + ".supabase.co" && username === "postgres";
  const pooled = reference && /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) && username === "postgres." + reference;
  const keys = [...url.searchParams.keys()];
  if (!reference || project.protocol !== "https:" || project.pathname !== "/" || project.port ||
      project.username || project.password || project.search || project.hash || !password ||
      (!direct && !pooled) || (url.port || "5432") !== "5432" || url.pathname !== "/postgres" ||
      url.searchParams.get("sslmode") !== "verify-full" || new Set(keys).size !== keys.length ||
      keys.some(key => !["sslmode", "schema", "connection_limit", "pool_timeout"].includes(key)) ||
      (url.searchParams.has("schema") && url.searchParams.get("schema") !== "public")) {
    throw new Error("The backup worker requires the matching Supabase database on port 5432 with verified TLS.");
  }
  const connection = new URL(url);
  for (const key of keys) connection.searchParams.delete(key);
  return {
    url, remote: true,
    clientOptions: {
      connectionString: connection.toString(), connectionTimeoutMillis: 10_000,
      ssl: { ca: readFileSync(certificate, "utf8"), rejectUnauthorized: true },
    },
    pgEnvironment: { PGPASSWORD: password, PGSSLMODE: "verify-full", PGSSLROOTCERT: certificate },
  };
}
