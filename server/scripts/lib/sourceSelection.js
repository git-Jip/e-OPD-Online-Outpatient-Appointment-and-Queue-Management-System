import { createHash } from "node:crypto";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TYPES = new Set([
  "User", "PatientProfile", "DoctorProfile", "DoctorSecretaryProfile",
  "StaffProfile", "Administrator", "Appointment", "MedicalRequest",
  "Payment", "QueueEntry", "MedicalDocument", "DoctorSchedule",
  "QueueSession", "ServicePriceRule", "PaymentLineItem",
  "PaymentCheckoutSession", "PriorityRequest",
]);
const PROFILE_FOR_ROLE = {
  PATIENT: "PatientProfile", DOCTOR: "DoctorProfile",
  DOCTOR_SECRETARY: "DoctorSecretaryProfile", OPD_STAFF: "StaffProfile",
  ADMIN: "Administrator",
};
const ROLE_FOR_PROFILE = Object.fromEntries(
  Object.entries(PROFILE_FOR_ROLE).map(([role, profile]) => [profile, role]),
);
const key = (row) => `${row.type}:${row.id}`;
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const exactKeys = (value, keys) => value && typeof value === "object" && !Array.isArray(value)
  && Object.keys(value).sort().join("|") === [...keys].sort().join("|");

export function snapshotDigest(rows) {
  const stable = [...rows].sort((a, b) => key(a).localeCompare(key(b)));
  return digest(stable.map((row) => [
    row.type, row.id, row.updatedAt, row.rowFingerprint ?? null,
    row.role ?? null, row.isDemo ?? null,
    [...row.refs].sort(), row.fileFingerprint ?? null, row.fileVerified ?? null,
  ]));
}

export function makeManifest(rows) {
  const issues = assessRows(rows);
  return {
    version: 1,
    snapshotDigest: snapshotDigest(rows),
    approver: null,
    entries: [...rows].sort((a, b) => key(a).localeCompare(key(b)))
      .map(({ type, id }) => ({
        type, id,
        disposition: issues.get(`${type}:${id}`).has("demo") ? "excluded" : "unreviewed",
      })),
  };
}

export function assessRows(rows) {
  const byKey = new Map(rows.map((row) => [key(row), row]));
  if (byKey.size !== rows.length) throw new Error("Duplicate source identity");
  const profiles = new Map();
  const documents = new Map();
  for (const row of rows) {
    if (ROLE_FOR_PROFILE[row.type]) {
      const id = `User:${row.userId}`;
      profiles.set(id, [...(profiles.get(id) ?? []), row]);
    }
    if (row.type === "MedicalDocument") documents.set(`MedicalRequest:${row.id}`, row);
  }
  const memo = new Map();
  const visit = (row, visiting = new Set()) => {
    const id = key(row);
    if (memo.has(id)) return memo.get(id);
    if (visiting.has(id)) return new Set();
    visiting.add(id);
    const reasons = new Set();
    if (row.isDemo) reasons.add("demo");
    if ((row.type === "MedicalDocument" && !row.fileVerified)
      || (row.type === "MedicalRequest" && documents.get(id)?.fileVerified === false)) {
      reasons.add("file-unverified");
    }
    if (row.type === "User") {
      const matches = profiles.get(id) ?? [];
      if (!PROFILE_FOR_ROLE[row.role] || matches.length !== 1
        || matches[0].type !== PROFILE_FOR_ROLE[row.role]) {
        reasons.add("role-mismatch");
      }
    }
    if (ROLE_FOR_PROFILE[row.type] && byKey.get(`User:${row.userId}`)?.role !== ROLE_FOR_PROFILE[row.type]) {
      reasons.add("role-mismatch");
    }
    for (const ref of row.refs) {
      const parent = byKey.get(ref);
      if (!parent) reasons.add("missing-dependency");
      else for (const reason of visit(parent, visiting)) reasons.add(reason);
    }
    visiting.delete(id);
    memo.set(id, reasons);
    return reasons;
  };
  return new Map(rows.map((row) => [key(row), visit(row)]));
}

export function validateManifest(manifest, rows) {
  if (!exactKeys(manifest, ["version", "snapshotDigest", "approver", "entries"])
    || manifest.version !== 1 || manifest.snapshotDigest !== snapshotDigest(rows)
    || !Array.isArray(manifest.entries)) throw new Error("Invalid or stale manifest");
  if (manifest.approver !== null && (!exactKeys(manifest.approver, ["name", "role", "reviewedAt"])
    || ![manifest.approver.name, manifest.approver.role].every((value) => typeof value === "string" && value.trim())
    || typeof manifest.approver.reviewedAt !== "string"
    || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(manifest.approver.reviewedAt)
    || Number.isNaN(Date.parse(manifest.approver.reviewedAt)))) throw new Error("Invalid approver");
  const source = new Map(rows.map((row) => [key(row), row]));
  const entries = new Map();
  for (const entry of manifest.entries) {
    if (!exactKeys(entry, ["type", "id", "disposition"]) || !TYPES.has(entry.type)
      || !UUID.test(entry.id) || !["unreviewed", "approved", "excluded"].includes(entry.disposition)
      || !source.has(key(entry)) || entries.has(key(entry))) throw new Error("Invalid manifest entry");
    entries.set(key(entry), entry.disposition);
  }
  if (entries.size !== source.size) throw new Error("Incomplete manifest");
  const issues = assessRows(rows);
  const profiles = new Map(rows.filter((row) => ROLE_FOR_PROFILE[row.type])
    .map((row) => [`User:${row.userId}`, key(row)]));
  const documents = new Map(rows.filter((row) => row.type === "MedicalDocument")
    .map((row) => [`MedicalRequest:${row.id}`, key(row)]));
  const paymentChildren = new Map();
  for (const row of rows.filter((item) => ["PaymentLineItem", "PaymentCheckoutSession"].includes(item.type))) {
    for (const ref of row.refs.filter((item) => item.startsWith("Payment:"))) {
      paymentChildren.set(ref, [...(paymentChildren.get(ref) ?? []), key(row)]);
    }
  }
  for (const row of rows) {
    if (entries.get(key(row)) !== "approved") continue;
    if (!manifest.approver || issues.get(key(row)).size
      || row.refs.some((ref) => entries.get(ref) !== "approved")
      || (row.type === "User" && entries.get(profiles.get(key(row))) !== "approved")
      || (row.type === "MedicalRequest" && documents.has(key(row))
        && entries.get(documents.get(key(row))) !== "approved")
      || (row.type === "Payment"
        && (paymentChildren.get(key(row)) ?? []).some((child) => entries.get(child) !== "approved"))) {
      throw new Error("Approval has unresolved source or dependencies");
    }
  }
  return { entries, issues };
}

export function selectApprovedRows(manifest, rows) {
  const { entries } = validateManifest(manifest, rows);
  return rows.filter((row) => entries.get(key(row)) === "approved");
}

export function summarize(rows, manifest = makeManifest(rows)) {
  const { entries, issues } = validateManifest(manifest, rows);
  const counts = {};
  for (const row of rows) {
    const bucket = counts[row.type] ??= {
      total: 0, approved: 0, unreviewed: 0, excluded: 0,
      demo: 0, roleMismatch: 0, missingDependency: 0, fileUnverified: 0,
    };
    bucket.total += 1;
    bucket[entries.get(key(row))] += 1;
    if (issues.get(key(row)).has("demo")) bucket.demo += 1;
    if (issues.get(key(row)).has("role-mismatch")) bucket.roleMismatch += 1;
    if (issues.get(key(row)).has("missing-dependency")) bucket.missingDependency += 1;
    if (issues.get(key(row)).has("file-unverified")) bucket.fileUnverified += 1;
  }
  return { snapshotDigest: manifest.snapshotDigest, counts };
}
