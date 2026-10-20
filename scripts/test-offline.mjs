import { spawn } from "node:child_process";
import { readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const server = join(root, "server");
const rootUnit = ["tests/unit/offline-clock.test.js", "tests/unit/offline-sync-scheduler.test.js",
  "tests/unit/offline-vault-crypto.test.js", "tests/unit/offline-dashboard-preparation-selection.test.js",
  "tests/offline-unit/local-queue.test.js",
  "tests/offline-unit/offline-billing.test.js"];
const serverUnit = (await readdir(join(server, "tests", "unit"))).filter((name) => /^offline-.*\.test\.js$/.test(name))
  .map((name) => `tests/unit/${name}`);
const serverIntegration = (await readdir(join(server, "tests", "integration")))
  .filter((name) => /^offline-.*\.test\.js$/.test(name)).map((name) => `tests/integration/${name}`);

async function run(cwd, label, executable, args) {
  process.stdout.write(`\nOffline qualification: ${label}\n`);
  const child = spawn(executable, args, { cwd, env: { ...process.env, NODE_ENV: "test" }, stdio: "inherit" });
  const timeout = setTimeout(() => child.kill(), 120_000);
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (exitCode, signal) => signal ? reject(new Error(`${label} terminated by ${signal}`)) : resolve(exitCode));
  }).finally(() => clearTimeout(timeout));
  if (code !== 0) process.exit(code ?? 1);
}

await run(root, "browser-side units", process.execPath, ["--test", ...rootUnit]);
for (const file of [...serverUnit, ...serverIntegration]) {
  await run(server, file, process.execPath, ["--import", "tsx", "tests/run-integration-test.js", file]);
}
