import pg from "pg";
import {
  expectedRelease, PreflightFailure, productionConnection,
} from "./lib/productionEmptyPreflight.js";
import { reconcileProductionAccessSeed } from "./lib/productionAccessSeed.js";

async function main() {
  if (process.argv.length === 3 && process.argv[2] === "--help") {
    process.stdout.write("Set EOPD_PRODUCTION_DATABASE_URL from a private secret store. Run node server/scripts/production-access-seed.js [--apply]. Preview is the default; --apply writes only the missing access seed.\n");
    return;
  }
  if (process.argv.length > 3 || (process.argv.length === 3 && process.argv[2] !== "--apply")) {
    throw new PreflightFailure("arguments");
  }
  const config = productionConnection(process.env.EOPD_PRODUCTION_DATABASE_URL);
  const release = await expectedRelease();
  const client = new pg.Client(config);
  try {
    try { await client.connect(); }
    catch { throw new PreflightFailure("connection"); }
    const result = await reconcileProductionAccessSeed(client, release,
      { apply: process.argv[2] === "--apply" });
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((error) => {
  const check = error instanceof PreflightFailure ? error.check : "connection-or-release";
  process.stderr.write(`${JSON.stringify({ status: "failed", check })}\n`);
  process.exitCode = 1;
});
