import "dotenv/config";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";

const target = process.argv[2];
if (!target || !/^tests\/integration\/[a-z0-9-]+\.test\.js$/.test(target)) {
  throw new Error("Provide a repository integration test path.");
}
const configured = new URL(process.env.DATABASE_URL);
if (!["localhost", "127.0.0.1"].includes(configured.hostname)) {
  throw new Error("Disposable test databases must use local PostgreSQL.");
}
const databaseName = `eopd_fixture_${randomBytes(8).toString("hex")}_test`;
if (!/^eopd_fixture_[a-f0-9]{16}_test$/.test(databaseName)) throw new Error("Invalid test database target.");
const adminUrl = new URL(configured);
adminUrl.pathname = "/postgres";
const testUrl = new URL(configured);
testUrl.pathname = `/${databaseName}`;
const serverRoot = fileURLToPath(new URL("../", import.meta.url));
const admin = new pg.Client({ connectionString: adminUrl.toString() });
const childEnv = { ...process.env, DATABASE_URL: testUrl.toString(), NODE_ENV: "test", PHILSMS_API_TOKEN: "", PHILSMS_SENDER_ID: "" };
let created = false;

async function removeDisposableDatabase() {
  // This exact random name was created below; never derive a deletion target
  // from the configured application's database name.
  for (let attempt = 0; ; attempt++) {
    try {
      await admin.query(`DROP DATABASE "${databaseName}" WITH (FORCE)`);
      break;
    } catch (error) {
      // A just-finished fixture can still have a privileged autovacuum worker.
      // Wait for it to exit instead of granting the application broader privileges.
      if (error.code !== "42501" || attempt >= 20) throw error;
      await delay(500);
    }
  }
  console.log("Disposable test database removed.");
}

try {
  await admin.connect();
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  created = true;
  const migration = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
    cwd: serverRoot, env: childEnv, encoding: "utf8",
  });
  if (migration.status !== 0) {
    // Database URLs and credentials must not escape through migration output.
    const output = `${migration.stderr ?? ""}\n${migration.stdout ?? ""}`.replaceAll(testUrl.toString(), "[test database]");
    throw new Error(`Disposable schema setup failed: ${output.slice(-3000)}`);
  }
  console.log("Disposable test database migrated successfully.");
  const result = spawnSync(process.execPath, ["--import", "tsx", "tests/run-integration-test.js", target, "--disable-sms"], {
    cwd: serverRoot, env: childEnv, stdio: "inherit",
  });
  process.exitCode = result.status ?? 1;
} finally {
  try {
    if (created) await removeDisposableDatabase();
  } finally {
    await admin.end();
  }
}
