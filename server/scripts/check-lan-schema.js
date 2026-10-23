import { readFile } from "node:fs/promises";
import { createCloudTestDatabase } from "../tests/integration/support/lan-cloud-database.js";
import { createLocalTestDatabase } from "../tests/integration/support/lan-local-database.js";
import { runCommand } from "../src/lan/qualification/runner.js";

const cloud = await createCloudTestDatabase(); let local;
try {
  local = await createLocalTestDatabase();
  for (const name of ["20261021180000_lan_domain_fences", "20261021190000_lan_gateway_evidence", "20261022030000_lan_clinical_application", "20261022040000_lan_financial_application", "20261022050000_lan_handover", "20261022060000_lan_provider_review"])
    await cloud.client.query(await readFile(new URL(`../prisma/migrations/${name}/migration.sql`, import.meta.url), "utf8"));
  for (const [id, database, schema, config] of [["cloud", cloud, "prisma/schema.prisma", "prisma.config.ts"], ["local", local, "prisma/lan/schema.prisma", "prisma.lan.config.ts"]]) {
    const result = await runCommand(id, ["node_modules/prisma/build/index.js", "migrate", "diff", "--config", config, "--from-config-datasource", "--to-schema", schema, "--exit-code"],
      { cwd: new URL("../", import.meta.url), env: { ...process.env, DATABASE_URL: database.url, LAN_DATABASE_URL: database.url }, timeoutMs: 60000 });
    process.stdout.write(`${id}: ${result.state}\n`); if (result.state !== "PASSED") { process.exitCode = 1; process.stderr.write(result.output.slice(-4000)); }
  }
} finally { await local?.close(); await cloud.close(); }
