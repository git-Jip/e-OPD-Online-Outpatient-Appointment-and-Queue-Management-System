import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import pg from "pg";
import { makeManifest, summarize } from "./lib/sourceSelection.js";
import { verifyLocalMedicalDocument } from "./lib/sourceFiles.js";
import { makeReviewPacket, reviewColumnsFor } from "./lib/sourceReview.js";

const TABLES = [
  "User", "PatientProfile", "DoctorProfile", "DoctorSecretaryProfile",
  "StaffProfile", "Administrator", "Appointment", "MedicalRequest",
  "Payment", "QueueEntry", "DoctorSchedule", "QueueSession", "ServicePriceRule",
  "PaymentLineItem", "PaymentCheckoutSession", "PriorityRequest",
];
const scriptRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const quote = (value) => '"' + value.replaceAll('"', '""') + '"';
const hash = (value) => createHash("sha256").update(value).digest("hex");
const privateLocalPath = (value) => {
  if (!path.isAbsolute(value) || value.startsWith("\\\\")
    || path.resolve(value).toLowerCase().startsWith(`${scriptRoot.toLowerCase()}${path.sep}`)) {
    throw new Error("Private manifest path must be local and outside the repository");
  }
  return value;
};

function sourceUrl() {
  const raw = process.env.EOPD_SOURCE_DATABASE_URL;
  if (!raw) throw new Error("EOPD_SOURCE_DATABASE_URL is required");
  const url = new URL(raw);
  if (!["postgres:", "postgresql:"].includes(url.protocol)
    || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
    || !url.pathname.slice(1) || url.hash
    || [...url.searchParams].some(([name, value]) => name !== "schema" || value !== "public")) {
    throw new Error("Source must be a local PostgreSQL database");
  }
  // Prisma's schema hint is not a pg connection option. Drop it before connecting.
  url.search = "";
  if (url.hostname === "localhost") url.hostname = "127.0.0.1";
  return url.toString();
}

function argumentsForRun(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    if (!["--manifest-out", "--review", "--review-packet-out"].includes(flag) || !args[index + 1]
      || options[flag]) throw new Error("Unsupported or repeated inventory option");
    options[flag] = privateLocalPath(args[index + 1]);
  }
  return options;
}

async function loadRows(client, withReviewDetails = false) {
  const fkResult = await client.query(`
    SELECT tc.table_name AS source_table, kcu.column_name AS source_column,
           ccu.table_name AS target_table
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_schema = kcu.constraint_schema
     AND tc.constraint_name = kcu.constraint_name
    JOIN information_schema.constraint_column_usage ccu
      ON tc.constraint_schema = ccu.constraint_schema
     AND tc.constraint_name = ccu.constraint_name
    WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'
  `);
  const roles = new Map((await client.query('SELECT id, code FROM "Role"')).rows
    .map((row) => [row.id, row.code]));
  const untrackedRelated = {};
  const omitted = [...new Set(fkResult.rows
    .filter((fk) => TABLES.includes(fk.target_table) && !TABLES.includes(fk.source_table))
    .map((fk) => fk.source_table))].sort();
  for (const table of omitted) {
    untrackedRelated[table] = Number((await client.query(`SELECT count(*) AS total FROM ${quote(table)}`)).rows[0].total);
  }
  const rows = [];
  const reviewDetails = new Map();
  for (const type of TABLES) {
    const links = fkResult.rows.filter((fk) => fk.source_table === type && fk.target_table !== "Role");
    const columns = new Set(["id", ...links.map((link) => link.source_column)]);
    if (!["PaymentLineItem", "PriorityRequest"].includes(type)) columns.add("updatedAt");
    if (type === "User") ["roleId", "isDemo"].forEach((column) => columns.add(column));
    if (type === "MedicalRequest") {
      ["documentStoragePath", "documentFileName", "documentFileSize"]
        .forEach((column) => columns.add(column));
    }
    if (withReviewDetails) reviewColumnsFor(type).forEach((column) => columns.add(column));
    const selected = [...columns].map(quote).join(", ");
    const fingerprint = `encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex') AS "rowFingerprint"`;
    for (const record of (await client.query(`SELECT ${selected}, ${fingerprint} FROM ${quote(type)} t`)).rows) {
      const refs = links.filter((link) => record[link.source_column])
        .map((link) => `${link.target_table}:${record[link.source_column]}`);
      const row = {
        type, id: record.id,
        updatedAt: record.updatedAt?.toISOString() ?? null,
        rowFingerprint: record.rowFingerprint,
        refs,
      };
      if (type === "User") {
        row.role = roles.get(record.roleId) ?? null;
        row.isDemo = record.isDemo;
      }
      if (["PatientProfile", "DoctorProfile", "DoctorSecretaryProfile", "StaffProfile", "Administrator"].includes(type)) {
        row.userId = record.userId;
      }
      rows.push(row);
      if (withReviewDetails) {
        reviewDetails.set(`${type}:${record.id}`, Object.fromEntries(
          reviewColumnsFor(type).map((column) => [column, record[column]]),
        ));
      }
      if (type === "MedicalRequest"
        && (record.documentStoragePath || record.documentFileName || record.documentFileSize)) {
        const file = await verifyLocalMedicalDocument(
          record.documentStoragePath,
          record.documentFileSize,
          process.env.EOPD_SOURCE_STORAGE_ROOT,
        );
        rows.push({
          type: "MedicalDocument", id: record.id,
          updatedAt: row.updatedAt,
          rowFingerprint: row.rowFingerprint,
          refs: [`MedicalRequest:${record.id}`],
          fileFingerprint: file.fileFingerprint ?? hash(record.documentStoragePath ?? ""),
          fileVerified: file.fileVerified,
        });
      }
    }
  }
  return { rows, untrackedRelated, reviewDetails };
}

async function main() {
  const options = argumentsForRun(process.argv.slice(2));
  const client = new pg.Client({
    connectionString: sourceUrl(),
    options: "-c default_transaction_read_only=on",
    application_name: "e-opd-source-inventory",
  });
  try {
    await client.connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const { rows, untrackedRelated, reviewDetails } = await loadRows(
      client, Boolean(options["--review-packet-out"]),
    );
    const generated = makeManifest(rows);
    const reviewed = options["--review"]
      ? JSON.parse(await fs.readFile(options["--review"], "utf8")) : generated;
    const report = { ...summarize(rows, reviewed), untrackedRelated };
    const packet = options["--review-packet-out"]
      ? makeReviewPacket(reviewed, rows, reviewDetails) : null;
    await client.query("ROLLBACK");
    if (options["--manifest-out"]) {
      const target = options["--manifest-out"];
      const handle = await fs.open(target, "wx", 0o600);
      try { await handle.writeFile(`${JSON.stringify(generated, null, 2)}\n`); }
      finally { await handle.close(); }
    }
    if (packet) {
      const handle = await fs.open(options["--review-packet-out"], "wx", 0o600);
      try { await handle.writeFile(`${JSON.stringify(packet, null, 2)}\n`); }
      finally { await handle.close(); }
    }
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((error) => {
  // Database messages and paths can contain sensitive information; emit only a safe code.
  const code = /^[A-Z0-9]{5}$/.test(error.code ?? "") ? error.code : "INVENTORY_FAILED";
  process.stderr.write(`Source inventory stopped (${code}).\n`);
  process.exitCode = 1;
});
