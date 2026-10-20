import { canonicalJson } from "../../../shared/offlineProtocol.js";
import { OFFLINE_SNAPSHOT_LIMITS as limits, OFFLINE_SNAPSHOT_SECTIONS } from "../../../shared/offlineSnapshotProtocol.js";

const encoder = new TextEncoder();
async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(canonicalJson(value)));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Run before committing the encrypted snapshot and again when reading it from
// storage. This function never changes an existing vault or pending captures.
export async function verifyOfflineSnapshot(dataset, expected, expectedManifestHash) {
  if (!dataset || Object.keys(dataset).sort().join(",") !== "manifest,sections,v" || dataset.v !== 1
      || encoder.encode(canonicalJson(dataset)).byteLength > limits.bytes || !/^[0-9a-f]{64}$/.test(expectedManifestHash)) throw new Error("Invalid offline snapshot.");
  const m = dataset.manifest;
  if (!m || Object.keys(m).sort().join(",") !== "complete,contentHash,generatedAt,identity,sections,v" || m.v !== 1 || m.complete !== true
      || typeof m.generatedAt !== "string" || !Number.isFinite(Date.parse(m.generatedAt))
      || !m.identity || Object.keys(m.identity).sort().join(",") !== "clinicDate,deviceId,doctorId,grantId,ownerUserId,preparationId,queueSessionId,role") throw new Error("Incomplete offline manifest.");
  for (const field of ["preparationId", "grantId", "deviceId", "ownerUserId", "doctorId", "queueSessionId", "clinicDate", "role"]) {
    if (!Object.hasOwn(expected, field) || m.identity?.[field] !== expected[field]) throw new Error("This snapshot belongs to another preparation.");
  }
  const required = OFFLINE_SNAPSHOT_SECTIONS[expected.role];
  if (!required || Object.keys(dataset.sections).sort().join(",") !== [...required].sort().join(",")
      || Object.keys(m.sections).sort().join(",") !== [...required].sort().join(",")) throw new Error("Required offline sections are missing.");
  for (const name of required) {
    const rows = dataset.sections[name];
    const entry = m.sections[name];
    const maximum = name === "clinic" || name === "registration" ? 1 : name === "schedules" ? limits.schedules + limits.exceptions : limits[name];
    if (!Array.isArray(rows) || rows.length > maximum || ((name === "clinic" || name === "registration") && rows.length !== 1)
        || !entry || Object.keys(entry).sort().join(",") !== "count,digest,rows" || entry.count !== rows.length
        || !Array.isArray(entry.rows) || entry.rows.length !== rows.length || new Set(rows.map((r) => r.id)).size !== rows.length
        || rows.some((r, i) => typeof r.id !== "string" || !/^[0-9a-f]{64}$/.test(r.version)
          || canonicalJson(entry.rows[i]) !== canonicalJson({ id: r.id, version: r.version }))) throw new Error("An offline section is incomplete or too large.");
    if (await digest(rows) !== entry.digest) throw new Error("An offline section was altered.");
  }
  if (await digest(dataset.sections) !== m.contentHash || await digest(dataset) !== expectedManifestHash) throw new Error("The snapshot does not match its signed manifest.");
  return dataset;
}
