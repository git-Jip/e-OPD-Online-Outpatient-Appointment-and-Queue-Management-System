// This boundary is shared by the local runtime and its explicit Prisma config.
// It deliberately never consults DATABASE_URL or the cloud environment module.
export function localDatabaseUrl(value) {
  if (!value) throw new Error("LAN_DATABASE_URL is required; cloud DATABASE_URL is never a fallback.");
  const url = new URL(value);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const local = host === "localhost" || host === "::1" ||
    /^127(?:\.\d{1,3}){3}$/.test(host) && host.split(".").every(part => Number(part) <= 255);
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !local || url.hash ||
      !/^\/eopd_lan(?:_[a-z0-9_]+)?$/.test(url.pathname) ||
      [...url.searchParams].some(([key, val]) => key !== "schema" || val !== "public")) {
    throw new Error("LAN database must be loopback PostgreSQL named eopd_lan or eopd_lan_* without connection overrides.");
  }
  if (host === "localhost") url.hostname = "127.0.0.1";
  url.search = "";
  return url.href;
}
