import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createLanRecoverySnapshot } from "../src/lan/recovery/index.js";

// No cloud environment module or dotenv fallback is loaded by this appliance command.
try {
  const required = ["LAN_DATABASE_URL", "LAN_STORAGE_KEYS_PATH", "LAN_SERVER_ID", "LAN_RECOVERY_KEY_FILE", "LAN_RECOVERY_DESTINATION"];
  if (required.some(name => !process.env[name])) throw new Error("Explicit appliance backup configuration is required.");
  const keyPath = await realpath(process.env.LAN_RECOVERY_KEY_FILE), repository = await realpath(fileURLToPath(new URL("../../", import.meta.url)));
  const relative = path.relative(repository, keyPath);
  if (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative) ||
    path.dirname(keyPath) === await realpath(path.dirname(path.resolve(process.env.LAN_RECOVERY_DESTINATION)))) {
    throw new Error("The recovery key must be stored outside the repository and apart from the backup artifact.");
  }
  const keyBytes = await readFile(keyPath);
  const storageBytes = await readFile(process.env.LAN_STORAGE_KEYS_PATH);
  if (keyBytes.length > 256 || storageBytes.length > 65536) throw new Error("Protected recovery configuration exceeds its bound.");
  const result = await createLanRecoverySnapshot({ databaseUrl: process.env.LAN_DATABASE_URL,
    destination: process.env.LAN_RECOVERY_DESTINATION, expectedServerId: process.env.LAN_SERVER_ID,
    recoveryKey: keyBytes.toString("utf8").trim(), storageKeys: JSON.parse(storageBytes) });
  process.stdout.write(`${JSON.stringify(result)}\n`);
} catch {
  process.stderr.write("LAN_BACKUP_FAILED: verify explicit local configuration, separate recovery key custody, storage capacity and PostgreSQL tools.\n");
  process.exitCode = 1;
}
