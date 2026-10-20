import { generateKeyPairSync, randomBytes } from "node:crypto";
import { readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";
import { readOfflineKeys } from "../src/config/offlineKeys.js";

const envPath = fileURLToPath(new URL("../.env", import.meta.url));
const guardedNames = ["NODE_ENV", "EOPD_OFFLINE_CLINIC_RELEASE", "OFFLINE_GRANT_KEYS", "OFFLINE_RECOVERY_KEYS"];

function ring(purpose) {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const kid = `local_${purpose}_${randomBytes(8).toString("hex")}`;
  return JSON.stringify({ activeKid: kid, keys: [{ kid, privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }) }] });
}

function replaceOrAdd(source, name, value) {
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  const position = lines.findIndex((line) => new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=`).test(line));
  const entry = `${name}='${value}'`;
  if (position >= 0) lines[position] = entry;
  else lines.splice(lines.at(-1) === "" ? -1 : lines.length, 0, entry);
  return lines.join(newline) + (source.endsWith("\n") || source === "" ? "" : newline);
}

function assertUniqueEntries(source) {
  const counts = new Map(guardedNames.map((name) => [name, 0]));
  for (const line of source.split(/\r?\n/)) {
    const name = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)?.[1];
    if (counts.has(name)) counts.set(name, counts.get(name) + 1);
  }
  if ([...counts.values()].some((count) => count > 1)) {
    throw new Error("Offline configuration has duplicate entries; resolve them before enabling it.");
  }
}

function assertLocalDatabase(value) {
  let host;
  try { host = new URL(value).hostname.replace(/^\[|\]$/g, ""); }
  catch { throw new Error("A valid local DATABASE_URL is required for this setup command."); }
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error("This setup command requires a local database.");
  }
}

export function buildLocalOfflineConfiguration(original, environment = process.env) {
  assertUniqueEntries(original);
  const config = parse(original);
  if (!config.NODE_ENV) throw new Error("Set NODE_ENV to development or test before using this setup command.");
  for (const mode of [config.NODE_ENV, environment.NODE_ENV].filter(Boolean)) {
    if (mode !== "development" && mode !== "test") {
      throw new Error("This setup command runs only in development or test, never in production.");
    }
  }
  assertLocalDatabase(config.DATABASE_URL);
  if (environment.DATABASE_URL && environment.DATABASE_URL !== config.DATABASE_URL) {
    throw new Error("A process-level DATABASE_URL override prevents reliable local setup.");
  }
  for (const name of guardedNames.slice(1)) {
    if (environment[name] && environment[name] !== config[name]) {
      throw new Error(`A process-level ${name} override prevents reliable local setup.`);
    }
  }

  let next = original;
  if (!config.OFFLINE_GRANT_KEYS) next = replaceOrAdd(next, "OFFLINE_GRANT_KEYS", ring("signing"));
  if (!config.OFFLINE_RECOVERY_KEYS) next = replaceOrAdd(next, "OFFLINE_RECOVERY_KEYS", ring("recovery"));
  if (config.EOPD_OFFLINE_CLINIC_RELEASE !== "enabled") {
    next = replaceOrAdd(next, "EOPD_OFFLINE_CLINIC_RELEASE", "enabled");
  }

  const result = parse(next);
  if (result.EOPD_OFFLINE_CLINIC_RELEASE !== "enabled" || !result.OFFLINE_GRANT_KEYS || !result.OFFLINE_RECOVERY_KEYS) {
    throw new Error("Offline configuration could not be verified; no changes were saved.");
  }
  for (const name of guardedNames.slice(1)) {
    if (environment[name] && environment[name] !== result[name]) {
      throw new Error(`A process-level ${name} override prevents reliable local setup.`);
    }
  }
  readOfflineKeys(result);
  return next;
}

async function main() {
  const original = await readFile(envPath, "utf8");
  const next = buildLocalOfflineConfiguration(original);
  if (next === original) {
    console.log("Local offline clinic is already configured; existing keys were retained.");
    return;
  }

  const temporaryPath = `${envPath}.${randomBytes(8).toString("hex")}.tmp`;
  try {
    const current = await readFile(envPath, "utf8");
    if (current !== original) throw new Error("The local environment changed during setup; retry without overwriting it.");
    const mode = (await stat(envPath)).mode;
    await writeFile(temporaryPath, next, { flag: "wx", mode });
    await rename(temporaryPath, envPath);
  } finally {
    await unlink(temporaryPath).catch((error) => { if (error.code !== "ENOENT") throw error; });
  }
  console.log("Local offline clinic configured. Restart only the API process to load the keys; the tunnel can stay open.");
}

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === resolve(process.argv[1]).toLowerCase()) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
