import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "dotenv";
import { hospitalBackupConnection } from "../../src/services/hospitalBackupConnection.js";
import { resolvePrivatePath } from "./sourceFiles.js";

const repository = fileURLToPath(new URL("../../../", import.meta.url));
const productionReference = "khqovdlsgzjyfzmuckyy";

export function testMigrationTarget(values) {
  const reference = values.MIGRATION_TEST_PROJECT_REF?.trim();
  if (!/^[a-z0-9]{20}$/.test(reference ?? "") || reference === productionReference) {
    throw new Error("Migration requires a separate explicitly selected test project.");
  }
  let database;
  let project;
  try {
    database = new URL(values.MIGRATION_TARGET_DATABASE_URL.replace("[YOUR-PASSWORD]",
      encodeURIComponent(values.MIGRATION_TARGET_DATABASE_PASSWORD ?? "")));
    if (values.MIGRATION_TARGET_DATABASE_PASSWORD) database.password = encodeURIComponent(values.MIGRATION_TARGET_DATABASE_PASSWORD);
    project = new URL(values.MIGRATION_TARGET_SUPABASE_URL);
  } catch { throw new Error("The migration test connection settings are invalid."); }
  if (project.hostname !== reference + ".supabase.co" || !values.MIGRATION_TARGET_SUPABASE_SECRET_KEY ||
      !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(values.MIGRATION_TARGET_STORAGE_BUCKET ?? "")) {
    throw new Error("The migration test project and private storage settings do not match.");
  }
  if (!database.searchParams.has("sslmode")) database.searchParams.set("sslmode", "verify-full");
  const connection = hospitalBackupConnection(database.toString(), { allowRemote: true, supabaseUrl: project.toString() });
  if (!connection.remote) throw new Error("The migration destination must be the selected Supabase test project.");
  return { reference, connection, projectUrl: project.origin,
    secretKey: values.MIGRATION_TARGET_SUPABASE_SECRET_KEY, bucket: values.MIGRATION_TARGET_STORAGE_BUCKET };
}

export async function readHospitalMigrationConfig(file) {
  const location = await resolvePrivatePath(path.resolve(file), repository);
  const values = parse(await fs.readFile(location));
  const sourceEnvironment = parse(await fs.readFile(values.MIGRATION_SOURCE_ENV));
  const source = hospitalBackupConnection(sourceEnvironment.DATABASE_URL);
  if (source.remote) throw new Error("The original hospital database must remain local during test migration.");
  const target = testMigrationTarget(values);
  const backup = parse(await fs.readFile(values.MIGRATION_SOURCE_BACKUP_CONFIG));
  if (!backup.BACKUP_ENCRYPTION_KEY || backup.BACKUP_ENCRYPTION_KEY.length < 32) {
    throw new Error("The protected hospital backup encryption key is required.");
  }
  return { location, directory: path.dirname(location), values, sourceEnvironment, source, target, backup };
}

export async function writeHospitalTestWorkerConfig(config) {
  const root = path.join(config.directory, "worker-test");
  await fs.mkdir(root, { recursive: true, mode: 0o700 });
  if (path.dirname(await fs.realpath(root)) !== await fs.realpath(config.directory)) {
    throw new Error("The worker configuration directory is outside the private migration directory.");
  }
  const driveRoot = await fs.realpath(config.backup.BACKUP_LOCAL_DIRECTORY);
  const localDirectory = path.join(driveRoot, "migration-test", config.target.reference);
  await fs.mkdir(localDirectory, { recursive: true, mode: 0o700 });
  const relative = path.relative(driveRoot, await fs.realpath(localDirectory));
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("Test backup storage is outside the external drive.");
  const serialize = values => Object.entries(values).map(([key, value]) => key + "=" + JSON.stringify(String(value))).join("\n") + "\n";
  const backupFile = path.join(root, "backup.env");
  await fs.writeFile(backupFile, serialize({ ...config.backup, BACKUP_LOCAL_DIRECTORY: localDirectory.replaceAll("\\", "/"),
    B2_SNAPSHOT_PREFIX: config.backup.B2_PREFIX + "migration-test/" + config.target.reference + "/snapshots/",
  }), { mode: 0o600, flush: true });
  const workerFile = path.join(root, "worker.env");
  await fs.writeFile(workerFile, serialize({ WORKER_SOURCE_ENV: config.values.MIGRATION_SOURCE_ENV,
    DATABASE_URL: config.target.connection.url.toString(), SUPABASE_URL: config.target.projectUrl,
    SUPABASE_SERVICE_ROLE_KEY: config.target.secretKey, SUPABASE_STORAGE_BUCKET: config.target.bucket,
    EOPD_HOSPITAL_BACKUP_CONFIG: backupFile.replaceAll("\\", "/"),
  }), { mode: 0o600, flush: true });
  return { workerFile, backupFile, localDirectory };
}
