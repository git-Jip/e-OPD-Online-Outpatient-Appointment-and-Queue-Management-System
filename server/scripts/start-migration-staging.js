import "dotenv/config";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { Client } from "pg";
import { assertMigrationStagingEnvironment, isMigrationStagingChecksumValid } from "./assert-migration-staging.js";
import { decryptTotpSecret, readMfaKey } from "../src/security/applicationMfaCrypto.js";
import { migrationStagingClinicWritesEnabled } from "../src/security/migrationStagingPolicy.js";

let database;
let prisma;
let phase = "configuration";
try {
  const connection = assertMigrationStagingEnvironment();
  phase = "verified database connection";
  database = new Client(connection.clientOptions);
  await database.connect();
  if (!database.connection.stream.encrypted || !database.connection.stream.authorized) {
    throw new Error("Verified TLS is required.");
  }
  phase = "hosted table protection";
  const securityMigration = "20261116110000_protect_hosted_application_tables";
  const securitySql = await readFile(new URL(`../prisma/migrations/${securityMigration}/migration.sql`, import.meta.url));
  const migration = await database.query('SELECT checksum FROM public._prisma_migrations WHERE migration_name=$1 AND finished_at IS NOT NULL AND rolled_back_at IS NULL', [securityMigration]);
  if (migration.rows.length !== 1 || !isMigrationStagingChecksumValid(migration.rows[0].checksum, securitySql)) {
    throw new Error("The verified hosted migration is required.");
  }
  const protection = await database.query(`SELECT
    NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND NOT rowsecurity) AS rls,
    NOT has_schema_privilege('anon', 'public', 'USAGE') AND
    NOT has_schema_privilege('authenticated', 'public', 'USAGE') AS restricted`);
  if (!protection.rows[0].rls || !protection.rows[0].restricted) throw new Error("Hosted table protection is required.");
  phase = "copied authenticator key verification";
  const factors = await database.query('SELECT "userId", "secretEnvelope" FROM public."UserMfaFactor"');
  const mfaKey = readMfaKey();
  for (const factor of factors.rows) decryptTotpSecret(factor.secretEnvelope, factor.userId, mfaKey);
  mfaKey.fill(0);
  await database.end();
  database = null;
  phase = "HTTP startup";
  // Deliberately do not import src/server.js: copied queues and cleanup jobs
  // must not run while the hospital continues using its original system.
  const [{ app }, prismaModule, { env }, { attachRealtime }] = await Promise.all([
    import("../src/app.js"), import("../src/config/prisma.js"),
    import("../src/config/env.js"), import("../src/realtime.js"),
  ]);
  prisma = prismaModule.prisma;
  await prisma.$queryRaw`SELECT 1`;
  const server = createServer(app);
  const io = attachRealtime(server);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(env.PORT, "0.0.0.0", resolve);
  });
  console.log(`e-OPD migration staging API is listening on port ${env.PORT}. ${migrationStagingClinicWritesEnabled(env)
    ? "Clinic workflow testing is enabled." : "User edits are disabled."} Background jobs are disabled.`);
  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    io.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
} catch {
  console.error(`Unable to start migration staging during ${phase}. Check the private staging configuration and migration verification.`);
  await database?.end().catch(() => {});
  await prisma?.$disconnect().catch(() => {});
  process.exitCode = 1;
}
