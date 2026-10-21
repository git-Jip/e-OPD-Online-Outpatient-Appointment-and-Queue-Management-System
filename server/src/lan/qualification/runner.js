import { spawn } from "node:child_process";
import { mkdir, writeFile, readdir, readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { sourceVersion, repositoryRoot } from "./version.js";
import { createCloudTestDatabase } from "../../../tests/integration/support/lan-cloud-database.js";

export function isolatedTestEnvironment(databaseUrl, inherited = process.env) {
  const environment = { ...inherited };
  for (const key of Object.keys(environment)) if (/^(?:CLERK_|VITE_|PAYMONGO_|PHILSMS_|SMTP_|SUPABASE_|B2_|EOPD_OFFSITE_|EOPD_RELEASE_|EOPD_DEFENSE_|EOPD_APPLICATION_MFA_|VERCEL|CLINIC_OUTAGE_|LAN_)/.test(key)) delete environment[key];
  return { ...environment, DATABASE_URL: databaseUrl, DIRECT_URL: databaseUrl, TEST_DATABASE_URL: databaseUrl, LAN_TEST_ADMIN_URL: databaseUrl,
    NODE_ENV: "test", DOTENV_CONFIG_PATH: join(repositoryRoot, ".qualification-no-env"), EOPD_APPLICATION_MFA_RELEASE: "disabled",
    JWT_SECRET: "qualification-only-jwt-secret-never-a-runtime-key", STORAGE_DRIVER: "local", EOPD_OFFSITE_BACKUP_RELEASE: "disabled",
    VITE_CLERK_PUBLISHABLE_KEY: "", VITE_APPLICATION_MFA_RELEASE: "disabled", EOPD_TEST_CLERK_CONFIGURED: "false" };
}
export async function runCommand(id, args, { cwd = repositoryRoot, env = process.env, timeoutMs = 900000 } = {}) {
  const startedAt = new Date().toISOString(), start = performance.now();
  return new Promise(resolve => {
    let output = "", timedOut = false;
    const child = spawn(process.execPath, args, { cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const collect = data => { output = (output + String(data)).slice(-262144); };
    child.stdout.on("data", collect); child.stderr.on("data", collect);
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs); timer.unref();
    child.once("error", () => { clearTimeout(timer); resolve({ id, state: "UNAVAILABLE", exitCode: null, startedAt, durationMs: Math.round(performance.now() - start), output: "Could not start qualification command." }); });
    child.once("close", code => { clearTimeout(timer); resolve({ id, state: !timedOut && code === 0 ? "PASSED" : "FAILED", exitCode: code, startedAt,
      durationMs: Math.round(performance.now() - start), output: timedOut ? `Qualification command exceeded its time bound.\n${output}` : output }); });
  });
}
export async function qualifyLan({ suite = "lan", reportPath, onResult = () => {} } = {}) {
  if (!["lan", "regression", "browser"].includes(suite)) throw new Error("Choose lan, regression or browser qualification.");
  const before = await sourceVersion(), database = await createCloudTestDatabase();
  const env = isolatedTestEnvironment(database.url), results = [];
  try {
    if (suite === "regression") {
      const npm = process.env.npm_execpath;
      if (!npm) throw new Error("Run regression qualification through npm.");
      const result = await runCommand("ordinary-regression", [npm, "run", "test"], { env }); results.push(result); onResult(result);
      if (result.state !== "PASSED") {
        // npm's chained test command stops at its first failure. Still inspect
        // the remaining stages, while retaining the failed overall gate.
        const pkg = JSON.parse(await readFile(join(repositoryRoot, "package.json"), "utf8"));
        const scripts = [...pkg.scripts.test.matchAll(/npm --prefix server run (test:[\w:-]+)/g)].map(m => m[1]);
        const started = [...result.output.matchAll(/^> e-opd-server@\S+ (test:[\w:-]+)/gm)].map(m => m[1]);
        for (const script of scripts.slice(scripts.indexOf(started.at(-1)) + 1)) {
          const next = await runCommand(`ordinary:${script}`, [npm, "--prefix", "server", "run", script], { env }); results.push(next); onResult(next);
        }
      }
    } else if (suite === "browser") {
      const npm = process.env.npm_execpath;
      if (!npm) throw new Error("Run browser qualification through npm.");
      for (const [id, command] of [["build", [npm, "run", "build"]], ["lan-browser", [npm, "run", "test:e2e:lan"]],
        ["ordinary-browser", [join(repositoryRoot, "node_modules/@playwright/test/cli.js"), "test", "--config", "playwright.qualification.config.js"]],
        ["pwa", [npm, "run", "test:e2e:pwa"]]]) {
        const result = await runCommand(id, command, { env }); results.push(result); onResult(result);
      }
    } else {
      const root = join(repositoryRoot, "server"), loader = ["--import", "tsx", "--test", "--test-timeout=180000"];
      const units = (await readdir(join(root, "tests/unit"))).filter(name => name.endsWith(".test.js")).map(name => `tests/unit/${name}`);
      const integrations = (await readdir(join(root, "tests/integration"))).filter(name => /^lan-.*\.test\.js$/.test(name) && !/^lan-runtime-(?:http|lifecycle)/.test(name)).map(name => `tests/integration/${name}`);
      for (const [id, files] of [["unit", units], ["lan-failure-matrix", integrations]]) {
        // The matrix rebuilds independent cloud/local databases for every
        // scenario. Bound each case separately; its complete suite has a
        // larger budget than a single build or lint command.
        const result = await runCommand(id, [...loader, `--test-concurrency=${id === "unit" ? 2 : 4}`, ...files],
          { cwd: root, env, timeoutMs: id === "unit" ? 900000 : 3600000 }); results.push(result); onResult(result);
      }
      const npm = process.env.npm_execpath;
      if (!npm) throw new Error("Run LAN qualification through npm.");
      for (const [id, command, cwd] of [["strict-tls", [npm, "run", "test:lan-runtime"], root],
        ["lint", [npm, "run", "lint"], repositoryRoot], ["cloud-schema", [npm, "run", "prisma:validate"], root],
        ["local-schema", [npm, "run", "prisma:lan:validate"], root]]) {
        const result = await runCommand(id, command, { cwd, env: { ...env, LAN_DATABASE_URL: database.url } }); results.push(result); onResult(result);
      }
      const parity = await runCommand("migration-parity", ["--import", "tsx", "scripts/check-lan-schema.js"], { cwd: root, env }); results.push(parity); onResult(parity);
    }
  } finally { await database.close(); }
  const after = await sourceVersion();
  const report = { formatVersion: 1, suite, source: before, finishedSource: after, sourceUnchanged: before.fingerprint === after.fingerprint,
    createdAt: new Date().toISOString(), database: { disposable: true, loopback: true, removed: true }, physicalDevicesTested: 0,
    automatedPassed: results.length > 0 && results.every(r => r.state === "PASSED") && before.fingerprint === after.fingerprint,
    pilotReady: false, results: results.map(({ output: _output, ...result }) => result) };
  if (reportPath) { await mkdir(dirname(reportPath), { recursive: true }); await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 }); }
  return { report, results };
}
