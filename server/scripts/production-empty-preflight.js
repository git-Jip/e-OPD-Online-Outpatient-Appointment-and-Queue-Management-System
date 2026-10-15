import pg from "pg";
import {
  expectedRelease, PreflightFailure, productionConnection, runConnectedPreflight,
} from "./lib/productionEmptyPreflight.js";

async function main() {
  if (process.argv.length === 3 && process.argv[2] === "--help") {
    process.stdout.write("Set EOPD_PRODUCTION_DATABASE_URL from a private secret store, then run: node server/scripts/production-empty-preflight.js\n");
    return;
  }
  if (process.argv.length !== 2) throw new PreflightFailure("arguments");
  const config = productionConnection(process.env.EOPD_PRODUCTION_DATABASE_URL);
  const release = await expectedRelease();
  const client = new pg.Client(config);
  const result = await runConnectedPreflight(client, release);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

main().catch((error) => {
  const check = error instanceof PreflightFailure ? error.check : "connection-or-release";
  process.stderr.write(`${JSON.stringify({ status: "failed", check })}\n`);
  process.exitCode = 1;
});
