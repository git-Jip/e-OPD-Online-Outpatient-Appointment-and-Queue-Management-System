import { loadEnvFile } from "node:process";
import { resolve } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
import { qualifyLan } from "../src/lan/qualification/runner.js";

try { loadEnvFile(".env"); } catch { /* Explicit LAN_TEST_ADMIN_URL is sufficient. */ }
try {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.some(arg => !["--regression", "--browser"].includes(arg))) throw new Error("Unknown qualification option.");
  const suite = args.includes("--regression") ? "regression" : args.includes("--browser") ? "browser" : "lan";
  const { report } = await qualifyLan({ suite, reportPath: resolve(`../output/lan-phase10/${suite}.json`), onResult: result => {
    process.stdout.write(`${result.id}: ${result.state} (${result.durationMs} ms)\n`);
    if (result.state !== "PASSED") {
      const output = result.output.replace(/postgres(?:ql)?:\/\/[^\s"']+/gi, "[REDACTED_DATABASE_URL]");
      mkdirSync(resolve("../output/lan-phase10"), { recursive: true });
      writeFileSync(resolve(`../output/lan-phase10/${suite}-${result.id.replaceAll(":", "-")}.log`), output, { mode: 0o600 });
      process.stderr.write(output.slice(-12000));
    }
  } });
  if (!report.sourceUnchanged) process.stderr.write("SOURCE_CHANGED: results require qualification against a stable source version.\n");
  if (!report.automatedPassed) process.exitCode = 1;
  process.stdout.write("Physical hardware and supervised pilot remain unqualified.\n");
} catch { process.stderr.write("LAN_QUALIFICATION_FAILED: verify the isolated test database and qualification configuration.\n"); process.exitCode = 1; }
