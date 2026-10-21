import { readFile, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readLanConfig } from "./config.js";
import { createLanApp } from "./app.js";

const builtRoot = fileURLToPath(new URL("../../../client/dist/", import.meta.url));

export async function startLanRuntime({ env = process.env, tls, staticRoot = builtRoot, onFailure } = {}) {
  const config = readLanConfig(env);
  if (!config.enabled) return { enabled: false, close: async () => {} };
  const directory = await realpath(staticRoot);
  const index = await readFile(join(directory, "index.html"), "utf8");
  if (!index.includes("/assets/")) throw new Error("Build the current application shell before starting LAN foundation mode.");
  const credentials = tls ?? { cert: await readFile(config.certPath), key: await readFile(config.keyPath) };
  const { startLanService } = await import("./lifecycle.js");
  let security;
  try {
  const service = await startLanService(config, credentials, database => createLanApp({
    origin: config.origin, staticRoot: directory, database,
    access: security?.access,
    preparation: security?.preparation,
    queue: security?.queue,
    cloudOrigin: config.preparation?.cloudOrigin,
    clerkOrigin: config.preparation?.clerkOrigin,
  }), () => { security?.close(); onFailure?.(); }, async database => {
    if (config.preparation) {
      const { createLocalSecurity } = await import("./security/runtime.js");
      security = await createLocalSecurity(database, config.preparation);
    }
  });
  security?.attachRealtime(service.server);
  return { ...service, enabled: true, close: async () => { await security?.close(); await service.close(); } };
  } catch (error) { await security?.close(); throw error; }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const runtime = await startLanRuntime({ onFailure: () => { process.exitCode = 1; } });
    if (!runtime.enabled) process.stdout.write("LAN runtime is disabled.\n");
    else {
      process.stdout.write("LAN foundation service started; clinical work remains disabled.\n");
      const stop = () => { void runtime.close().catch(() => { process.exitCode = 1; }); };
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
    }
  } catch {
    process.stderr.write("LAN_START_FAILED: verify local configuration, schema, certificate and process ownership.\n");
    process.exitCode = 1;
  }
}
