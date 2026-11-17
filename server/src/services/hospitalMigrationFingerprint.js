import { createHash } from "node:crypto";

const changedColumns = new Map([
  ["MedicalRequest", "documentStoragePath"], ["MedicalCertificate", "documentStoragePath"],
  ["MedicalCertificateVersion", "documentStoragePath"], ["PriorityRequest", "documentStoragePath"],
  ["DoctorProfile", "profilePicture"],
]);
const quote = value => '"' + value.replaceAll('"', '""') + '"';

export async function hospitalDatabaseFingerprint(client, { ignoreStorage = false } = {}) {
  await client.query("SET TIME ZONE 'UTC'");
  const tables = (await client.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename COLLATE \"C\"")).rows;
  const result = {};
  for (const { tablename: table } of tables) {
    const column = ignoreStorage && changedColumns.get(table);
    const expression = "to_jsonb(record)" + (column ? " - '" + column + "'" : "");
    const rows = await client.query('SELECT (' + expression + ')::text AS row FROM public.' + quote(table) +
      ' AS record ORDER BY (' + expression + ')::text COLLATE "C"');
    const hash = createHash("sha256");
    for (const { row } of rows.rows) hash.update(row + "\n");
    result[table] = { count: rows.rowCount, sha256: hash.digest("hex") };
  }
  return result;
}

export function assertHospitalDatabaseFingerprint(expected, actual) {
  if (JSON.stringify(expected) !== JSON.stringify(actual)) {
    throw new Error("The migrated table contents differ from the verified source snapshot.");
  }
}
