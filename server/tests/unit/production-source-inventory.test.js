import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  makeManifest, selectApprovedRows, snapshotDigest, summarize, validateManifest,
} from "../../scripts/lib/sourceSelection.js";
import { resolvePrivatePath, verifyLocalMedicalDocument } from "../../scripts/lib/sourceFiles.js";
import { makeReviewPacket, reviewColumnsFor } from "../../scripts/lib/sourceReview.js";

const id = (number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const user = (number, role = "PATIENT", isDemo = false) => ({
  type: "User", id: id(number), updatedAt: "2026-10-14T00:00:00.000Z",
  role, isDemo, refs: [],
});
const patient = (number, userNumber) => ({
  type: "PatientProfile", id: id(number), userId: id(userNumber),
  updatedAt: "2026-10-14T00:00:00.000Z", refs: [`User:${id(userNumber)}`],
});
const approved = (rows) => ({
  ...makeManifest(rows),
  approver: { name: "Hospital reviewer", role: "Records officer", reviewedAt: "2026-10-14T00:00:00Z" },
  entries: makeManifest(rows).entries.map((entry) => ({ ...entry, disposition: "approved" })),
});

test("local account and profile are excluded even without a demo flag", () => {
  const rows = [user(1), patient(2, 1)];
  const manifest = makeManifest(rows);
  assert.equal(validateManifest(manifest, rows).entries.size, 2);
  assert.ok(manifest.entries.every((entry) => entry.disposition === "excluded"));
  assert.throws(() => validateManifest(approved(rows), rows), /entry/);
});

test("demo lineage and role mismatch cannot be approved", () => {
  const demo = [user(1, "PATIENT", true), patient(2, 1)];
  assert.throws(() => validateManifest(approved(demo), demo), /entry/);
  const wrongRole = [user(1, "DOCTOR"), patient(2, 1)];
  assert.throws(() => validateManifest(approved(wrongRole), wrongRole), /entry/);
  assert.equal(summarize(demo).counts.PatientProfile.demo, 1);
  assert.equal(summarize(wrongRole).counts.PatientProfile.roleMismatch, 1);
});

test("production selection rejects approval of even non-demo local rows", () => {
  const rows = [user(1, "PATIENT", true), patient(2, 1), user(3), patient(4, 3)];
  const manifest = makeManifest(rows);
  manifest.approver = {
    name: "Hospital reviewer", role: "Records officer", reviewedAt: "2026-10-14T00:00:00Z",
  };
  for (const entry of manifest.entries) {
    if ([id(3), id(4)].includes(entry.id)) entry.disposition = "approved";
  }
  assert.throws(() => selectApprovedRows(manifest, rows), /entry/);
  assert.deepEqual(selectApprovedRows(makeManifest(rows), rows), []);
});

test("a fictional-only source selects no rows for production", () => {
  const rows = [user(1), patient(2, 1), user(3, "PATIENT", true), patient(4, 3)];
  const manifest = makeManifest(rows);
  manifest.entries = manifest.entries.map((entry) => ({ ...entry, disposition: "excluded" }));
  assert.deepEqual(selectApprovedRows(manifest, rows), []);
  assert.equal(Object.values(summarize(rows, manifest).counts)
    .reduce((total, count) => total + count.excluded, 0), rows.length);
});

test("private review packet identifies records without copying secrets or narratives", () => {
  const rows = [user(1), patient(2, 1)];
  const details = new Map([
    [`User:${id(1)}`, { email: "patient@example.test", status: "ACTIVE",
      passwordHash: "secret-hash", firebaseUid: "development-id" }],
    [`PatientProfile:${id(2)}`, { firstName: "Test", lastName: "Patient",
      dateOfBirth: "2000-01-01", contactNumber: "09000000000",
      addressLine: "private address" }],
  ]);
  const packet = makeReviewPacket(makeManifest(rows), rows, details);
  assert.equal(packet.entries.length, 2);
  const account = packet.entries.find((entry) => entry.type === "User");
  const profile = packet.entries.find((entry) => entry.type === "PatientProfile");
  assert.equal(account.review.email, "patient@example.test");
  assert.equal(profile.review.firstName, "Test");
  assert.equal(profile.disposition, "excluded");
  assert.equal(profile.refs[0], `User:${id(1)}`);
  assert.doesNotMatch(JSON.stringify(packet), /secret-hash|development-id|private address/);
  assert.deepEqual(reviewColumnsFor("MedicalDocument"), []);
});

test("missing related rows are reported and approvals fail closed", () => {
  const rows = [patient(2, 1)];
  assert.equal(summarize(rows).counts.PatientProfile.missingDependency, 1);
  assert.throws(() => validateManifest(approved(rows), rows), /entry/);
});

test("duplicates, unknown fields, and missing entries are rejected", () => {
  const rows = [user(1), patient(2, 1)];
  const duplicate = makeManifest(rows);
  duplicate.entries.push({ ...duplicate.entries[0] });
  assert.throws(() => validateManifest(duplicate, rows), /entry/);
  const unknown = makeManifest(rows);
  unknown.entries[0].email = "private@example.test";
  assert.throws(() => validateManifest(unknown, rows), /entry/);
  const missing = makeManifest(rows);
  missing.entries.pop();
  assert.throws(() => validateManifest(missing, rows), /Incomplete/);
});

test("changed source snapshot invalidates review", () => {
  const rows = [user(1), patient(2, 1)];
  const manifest = makeManifest(rows);
  const changed = rows.map((row) => ({ ...row, rowFingerprint: "changed-without-updatedAt" }));
  assert.notEqual(snapshotDigest(rows), snapshotDigest(changed));
  assert.throws(() => validateManifest(manifest, changed), /stale/);
});

test("a second profile for one account is a role conflict", () => {
  const rows = [user(1), patient(2, 1), {
    type: "DoctorProfile", id: id(3), userId: id(1),
    updatedAt: null, refs: [`User:${id(1)}`],
  }];
  assert.equal(summarize(rows).counts.User.roleMismatch, 1);
  assert.throws(() => validateManifest(approved(rows), rows), /entry/);
});

test("a related appointment needs its reviewed patient and doctor", () => {
  const rows = [user(1), patient(2, 1), {
    type: "Appointment", id: id(3), updatedAt: null,
    refs: [`PatientProfile:${id(2)}`, `DoctorProfile:${id(4)}`],
  }];
  assert.equal(summarize(rows).counts.Appointment.missingDependency, 1);
  assert.throws(() => validateManifest(approved(rows), rows), /entry/);
});

test("ordinary report contains no UUID, contact, or file path", () => {
  const rows = [user(1), patient(2, 1), {
    type: "MedicalDocument", id: id(3), updatedAt: null,
    refs: [`MedicalRequest:${id(4)}`], fileFingerprint: "opaque-digest",
  }];
  const printed = JSON.stringify(summarize(rows));
  assert.doesNotMatch(printed, /00000000-0000-4000/);
  assert.doesNotMatch(printed, /private@example|storage|medical-requests/);
});

test("payment and checkout children remain excluded together", () => {
  const rows = [
    { type: "Payment", id: id(1), updatedAt: null, refs: [] },
    { type: "PaymentLineItem", id: id(2), updatedAt: null, refs: [`Payment:${id(1)}`] },
    { type: "PaymentCheckoutSession", id: id(3), updatedAt: null, refs: [`Payment:${id(1)}`] },
  ];
  const manifest = makeManifest(rows);
  assert.equal(validateManifest(manifest, rows).entries.size, 3);
  assert.deepEqual(selectApprovedRows(manifest, rows), []);
  manifest.entries.find((entry) => entry.type === "Payment").disposition = "approved";
  assert.throws(() => validateManifest(manifest, rows), /entry/);
});

test("medical request and document cannot be approved before file verification", () => {
  const rows = [
    { type: "MedicalRequest", id: id(1), updatedAt: null, refs: [] },
    { type: "MedicalDocument", id: id(1), updatedAt: null,
      refs: [`MedicalRequest:${id(1)}`], fileVerified: false },
  ];
  assert.equal(summarize(rows).counts.MedicalDocument.fileUnverified, 1);
  assert.throws(() => validateManifest(approved(rows), rows), /entry/);
  const verified = rows.map((row) => row.type === "MedicalDocument"
    ? { ...row, fileVerified: true, fileFingerprint: "file-content-digest" } : row);
  assert.equal(summarize(verified).counts.MedicalDocument.fileUnverified, 0);
  assert.deepEqual(selectApprovedRows(makeManifest(verified), verified), []);
});

test("local file check hashes content and rejects missing, mismatched, or outside files", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-source-file-"));
  t.after(async () => {
    const tempRoot = path.resolve(os.tmpdir());
    assert.equal(path.resolve(directory).startsWith(`${tempRoot}${path.sep}`), true);
    await fs.rm(directory, { recursive: true });
  });
  const root = path.join(directory, "medical-requests");
  await fs.mkdir(root);
  const target = path.join(root, "document.pdf");
  await fs.writeFile(target, "fictional test document");
  const expected = createHash("sha256").update("fictional test document").digest("hex");
  assert.deepEqual(await verifyLocalMedicalDocument(target, 23, root), {
    fileVerified: true, fileFingerprint: expected,
  });
  assert.equal((await verifyLocalMedicalDocument(target, 22, root)).fileVerified, false);
  assert.equal((await verifyLocalMedicalDocument(path.join(directory, "other.pdf"), 23, root)).fileVerified, false);
  await fs.unlink(target);
  assert.equal((await verifyLocalMedicalDocument(target, 23, root)).fileVerified, false);
});

test("private output path rejects a junction that points back into the repository", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-inventory-path-"));
  t.after(async () => fs.rm(directory, { recursive: true, force: true }));
  const repository = path.join(directory, "repository");
  await fs.mkdir(repository);
  const outside = path.join(directory, "outside.json");
  assert.equal(await resolvePrivatePath(outside, repository), outside);
  const link = path.join(directory, "repo-link");
  await fs.symlink(repository, link, process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(
    resolvePrivatePath(path.join(link, "private-manifest.json"), repository),
    /outside the repository/,
  );
});

test("inventory refuses hosted or option-overridden database URLs without leaking credentials", () => {
  for (const url of [
    "postgresql://name:secret@db.example.test/source",
    "postgresql://name:secret@localhost/source?host=db.example.test",
  ]) {
    const result = spawnSync(process.execPath, ["scripts/production-source-inventory.js"], {
      cwd: new URL("../../", import.meta.url),
      env: { ...process.env, EOPD_SOURCE_DATABASE_URL: url },
      encoding: "utf8",
      timeout: 5000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /INVENTORY_FAILED/);
    assert.doesNotMatch(result.stderr, /secret|db.example.test/);
  }
});
