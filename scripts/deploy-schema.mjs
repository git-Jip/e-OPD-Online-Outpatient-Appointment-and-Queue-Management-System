import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const serverDirectory = resolve(rootDirectory, "server");
const prismaCli = resolve(serverDirectory, "node_modules/prisma/build/index.js");

const usage = [
  "Usage: node scripts/deploy-schema.mjs --status|--apply --project-ref <ref>",
  "Set MIGRATION_DATABASE_URL to the project's direct Supabase URL with schema=public&sslmode=require.",
  "For --apply, also set SCHEMA_MIGRATION_CONFIRM to the same project ref.",
].join("\n");

export function migrationCommand(args, environment) {
  const [mode, projectFlag, projectRef] = args;
  if (
    args.length !== 3 ||
    !["--status", "--apply"].includes(mode) ||
    projectFlag !== "--project-ref" ||
    !/^[a-z0-9]+$/.test(projectRef ?? "")
  ) {
    throw new Error(usage);
  }

  const connectionString = environment.MIGRATION_DATABASE_URL;
  if (!connectionString) {
    throw new Error("MIGRATION_DATABASE_URL is required; the application DATABASE_URL is not used.");
  }

  let target;
  try {
    target = new URL(connectionString);
  } catch {
    throw new Error("MIGRATION_DATABASE_URL is not a valid database URL.");
  }

  if (
    !["postgres:", "postgresql:"].includes(target.protocol) ||
    target.hostname !== `db.${projectRef}.supabase.co` ||
    target.pathname !== "/postgres" ||
    target.username !== "postgres" ||
    !target.password ||
    (target.port && target.port !== "5432") ||
    target.searchParams.size !== 2 ||
    target.searchParams.getAll("schema").length !== 1 ||
    target.searchParams.get("schema") !== "public" ||
    target.searchParams.getAll("sslmode").length !== 1 ||
    target.searchParams.get("sslmode") !== "require"
  ) {
    throw new Error("Migration target must be the named Supabase project's direct PostgreSQL URL with schema=public and sslmode=require.");
  }

  if (mode === "--apply" && environment.SCHEMA_MIGRATION_CONFIRM !== projectRef) {
    throw new Error("Set SCHEMA_MIGRATION_CONFIRM to the named project ref before applying migrations.");
  }

  return {
    prismaAction: mode === "--apply" ? "deploy" : "status",
    connectionString,
    projectRef,
  };
}

function main() {
  if (process.argv.length === 3 && process.argv[2] === "--help") {
    console.log(usage);
    return 0;
  }

  let command;
  try {
    command = migrationCommand(process.argv.slice(2), process.env);
  } catch (error) {
    console.error(error.message);
    return 2;
  }

  if (!existsSync(prismaCli)) {
    console.error("Prisma CLI is missing. Install server dependencies before running this command.");
    return 2;
  }

  console.log(`Prisma migrate ${command.prismaAction}: ${command.projectRef}`);
  const result = spawnSync(process.execPath, [prismaCli, "migrate", command.prismaAction], {
    cwd: serverDirectory,
    env: { ...process.env, DATABASE_URL: command.connectionString },
    stdio: "inherit",
  });

  if (result.error) {
    console.error("Prisma migration command could not start.");
    return 1;
  }
  return result.status ?? 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
