import { isIP } from "node:net";
import { localDatabaseUrl } from "./databaseUrl.js";

export function readLanConfig(env = process.env) {
  const mode = env.LAN_RUNTIME ?? "disabled";
  if (!["disabled", "foundation"].includes(mode)) throw new Error("LAN_RUNTIME must be disabled or foundation.");
  if (mode === "disabled") return Object.freeze({ enabled: false });
  const origin = new URL(env.LAN_ORIGIN);
  if (origin.protocol !== "https:" || origin.username || origin.password || origin.pathname !== "/" ||
      origin.search || origin.hash || isIP(origin.hostname) || !origin.hostname.includes(".")) {
    throw new Error("LAN_ORIGIN must be one trusted HTTPS DNS origin without a path or credentials.");
  }
  const port = Number(origin.port || 443);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid LAN HTTPS port.");
  const bind = env.LAN_BIND ?? "127.0.0.1";
  if (!["127.0.0.1", "0.0.0.0", "::1", "::"].includes(bind)) throw new Error("Unsupported LAN_BIND.");
  if (!env.LAN_TLS_CERT_PATH || !env.LAN_TLS_KEY_PATH) throw new Error("Trusted LAN certificate/key paths are required.");
  let preparation;
  if (env.LAN_ACCESS && env.LAN_ACCESS !== "disabled") {
    if (env.LAN_ACCESS !== "preparation") throw new Error("LAN_ACCESS must be disabled or preparation.");
    const cloud = new URL(env.LAN_CLOUD_ORIGIN);
    if (cloud.protocol !== "https:" || cloud.pathname !== "/" || cloud.search || cloud.hash || cloud.username || cloud.password ||
        !/^[a-f0-9-]{36}$/.test(env.LAN_SERVER_ID ?? "") || !env.LAN_SERVER_SIGNER_PATH || !env.LAN_CLOUD_KEYS_PATH || !env.LAN_STORAGE_KEYS_PATH) {
      throw new Error("Explicit enrolled identity, fixed HTTPS cloud origin and dedicated key files are required.");
    }
    preparation = { origin: origin.origin, serverId: env.LAN_SERVER_ID, cloudOrigin: cloud.origin,
      signerPath: env.LAN_SERVER_SIGNER_PATH, cloudKeysPath: env.LAN_CLOUD_KEYS_PATH, storageKeysPath: env.LAN_STORAGE_KEYS_PATH,
      controller: env.LAN_AUTHORITY_CONTROLLER === "foundation", queue: env.LAN_QUEUE === "foundation" };
    if (env.LAN_CLERK_ORIGIN) {
      const clerk = new URL(env.LAN_CLERK_ORIGIN);
      if (clerk.protocol !== "https:" || clerk.pathname !== "/" || clerk.port || clerk.search || clerk.hash || clerk.username || clerk.password ||
        !/^(?:[a-z0-9-]+\.)+(?:clerk\.accounts\.dev|clerk\.com)$/.test(clerk.hostname)) throw new Error("An explicit Clerk HTTPS frontend origin is required.");
      preparation.clerkOrigin = clerk.origin;
    }
  }
  if (env.LAN_AUTHORITY_CONTROLLER && !["disabled", "foundation"].includes(env.LAN_AUTHORITY_CONTROLLER) ||
      env.LAN_AUTHORITY_CONTROLLER === "foundation" && !preparation) throw new Error("The foundation authority controller requires prepared access.");
  if (env.LAN_QUEUE && !["disabled", "foundation"].includes(env.LAN_QUEUE) || env.LAN_QUEUE === "foundation" && !preparation?.controller) {
    throw new Error("The foundation queue requires the prepared authority controller.");
  }
  return Object.freeze({ enabled: true, origin: origin.origin, hostname: origin.hostname, port, bind,
    databaseUrl: localDatabaseUrl(env.LAN_DATABASE_URL), certPath: env.LAN_TLS_CERT_PATH, keyPath: env.LAN_TLS_KEY_PATH, preparation });
}
