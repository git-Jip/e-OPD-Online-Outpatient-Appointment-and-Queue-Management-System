import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const action = process.argv[2];
if (!["validate", "generate", "deploy"].includes(action) || process.argv.length !== 3) {
  throw new Error("Use lan-prisma.js validate, generate or deploy.");
}
const env = { ...process.env };
// Nonconnecting validation/generation gets an inert URL. Migration never does.
if (action !== "deploy" && !env.LAN_DATABASE_URL) {
  env.LAN_DATABASE_URL = "postgresql://validation:unused@127.0.0.1:1/eopd_lan_validation";
}
const args = action === "deploy" ? ["migrate", "deploy"] : [action];
const result = spawnSync(process.execPath, [fileURLToPath(new URL("../node_modules/prisma/build/index.js", import.meta.url)),
  ...args, "--config", "prisma.lan.config.ts"], {
  cwd: fileURLToPath(new URL("../", import.meta.url)), env, stdio: "inherit",
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
