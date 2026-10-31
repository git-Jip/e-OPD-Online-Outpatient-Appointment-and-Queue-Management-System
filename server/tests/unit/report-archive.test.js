import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const directory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-report-archive-"));
const exportsDirectory = path.join(directory, "exports");
await fs.mkdir(exportsDirectory);
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
process.env.EXPORT_DIRECTORY = exportsDirectory;
const { prisma } = await import("../../src/config/prisma.js");
const { archiveReport, restoreReport, deleteReport, listReports, getReportDownload } = await import("../../src/services/staffOperationsService.js");
const { reportQuerySchema } = await import("../../src/common/validators/operationsSchemas.js");
const owner = "11111111-1111-4111-8111-111111111111";
const otherOwner = "22222222-2222-4222-8222-222222222222";
let sequence = 0;

function replace(t, target, key, implementation) {
  const original = target[key];
  const replacement = t.mock.fn(implementation);
  target[key] = replacement;
  t.after(() => { target[key] = original; });
  return replacement;
}

async function fixture(extra = {}) {
  const id = `33333333-3333-4333-8333-${String(++sequence).padStart(12, "0")}`;
  const fileName = `${id}.xlsx`;
  const storagePath = path.join(exportsDirectory, fileName);
  await fs.writeFile(storagePath, "test report bytes");
  return {
    id, fileName, storagePath, generatedById: owner, type: "APPOINTMENTS", format: "XLSX",
    status: "READY", filters: null, archivedAt: null, errorMessage: null,
    createdAt: new Date(`2026-10-31T01:${String(sequence).padStart(2, "0")}:00Z`),
    generatedAt: new Date("2026-10-31T01:00:00Z"), ...extra,
  };
}

function matches(row, where) {
  return Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true;
    if (value === null) return row[key] == null;
    if (value && typeof value === "object" && "not" in value) {
      return value.not === null ? row[key] != null : row[key] !== value.not;
    }
    return row[key] === value;
  });
}

function database(t, reports, options = {}) {
  const records = new Map(reports.map(report => [report.id, structuredClone(report)]));
  const audits = [];
  const locks = [];
  const pathLocks = [];
  const lockQueue = new Map();
  const report = {
    findFirst: async ({ where }) => structuredClone([...records.values()].find(row => matches(row, where)) ?? null),
    count: async ({ where }) => [...records.values()].filter(row => matches(row, where)).length,
    findMany: async ({ where, cursor, skip = 0, take, orderBy }) => {
      assert.deepEqual(orderBy, [{ createdAt: "desc" }, { id: "desc" }]);
      let rows = [...records.values()].filter(row => matches(row, where))
        .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
      if (cursor) rows = rows.slice(rows.findIndex(row => row.id === cursor.id) + skip);
      return structuredClone(rows.slice(0, take));
    },
    update: async ({ where, data }) => {
      const updated = { ...records.get(where.id), ...data };
      records.set(where.id, updated);
      return structuredClone(updated);
    },
    delete: async ({ where }) => {
      const row = records.get(where.id);
      assert.ok(row);
      records.delete(where.id);
      return row;
    },
  };
  const transaction = {
    report,
    auditTrail: { create: async ({ data }) => {
      if (options.auditFailure) throw new Error("fixture audit failure");
      audits.push(data);
      return data;
    } },
    $queryRaw: async (strings, ...values) => {
      assert.match(strings.join("?"), /FOR UPDATE/u);
      locks.push(values);
      return [];
    },
  };
  replace(t, prisma.oPDStaff, "findUnique", async () => ({ isActive: true }));
  for (const key of ["findFirst", "findMany", "count"]) replace(t, prisma.report, key, report[key]);
  replace(t, prisma, "$transaction", async callback => {
    const before = structuredClone([...records]);
    const beforeAudits = audits.length;
    const releases = [];
    const scopedTransaction = {
      ...transaction,
      $queryRaw: async (strings, ...values) => {
        if (!strings.join("?").includes("pg_advisory_xact_lock")) return transaction.$queryRaw(strings, ...values);
        const [key] = values;
        pathLocks.push(key);
        const previous = lockQueue.get(key) ?? Promise.resolve();
        let release;
        lockQueue.set(key, new Promise(resolve => { release = resolve; }));
        await previous;
        releases.push(release);
        return [];
      },
    };
    try {
      const result = await callback(scopedTransaction);
      if (options.commitFailure) throw new Error("fixture commit failure");
      return result;
    } catch (error) {
      records.clear();
      for (const [id, row] of before) records.set(id, row);
      audits.length = beforeAudits;
      throw error;
    } finally {
      for (const release of releases) release();
    }
  });
  return { records, audits, locks, pathLocks };
}

test("report views validate and active/archive lists keep owner, format, newest order and pagination", async t => {
  assert.equal(reportQuerySchema.parse({}).view, "ACTIVE");
  assert.equal(reportQuerySchema.safeParse({ view: "ALL" }).success, false);
  const first = await fixture();
  const second = await fixture();
  const archived = await fixture({ archivedAt: new Date(), format: "PDF" });
  const foreign = await fixture({ generatedById: otherOwner });
  database(t, [first, second, archived, foreign]);
  const page = await listReports(owner, { limit: 1, summary: "true" });
  assert.deepEqual(page.reports.map(report => report.id), [second.id]);
  assert.equal(page.nextCursor, second.id);
  assert.equal(page.summary.readyCount, 2);
  const next = await listReports(owner, { limit: 1, cursor: second.id });
  assert.deepEqual(next.reports.map(report => report.id), [first.id]);
  assert.equal(next.nextCursor, null);
  const old = await listReports(owner, { limit: 10, view: "ARCHIVED", format: "PDF", summary: "true" });
  assert.deepEqual(old.reports.map(report => report.id), [archived.id]);
  assert.equal(old.summary.readyCount, 1);
  assert.equal(old.reports[0].archivedAt, archived.archivedAt.toISOString());
});

test("archive and restore retain bytes, allow owned downloads, and audit actual changes once", async t => {
  const report = await fixture();
  const { records, audits, locks } = database(t, [report]);
  const archived = await archiveReport(owner, report.id);
  assert.ok(archived.archivedAt);
  assert.ok(records.get(report.id).archivedAt instanceof Date);
  assert.equal(await fs.readFile(report.storagePath, "utf8"), "test report bytes");
  assert.equal((await getReportDownload(owner, report.id)).storagePath, report.storagePath);
  await archiveReport(owner, report.id);
  assert.equal(audits.length, 1);
  const restored = await restoreReport(owner, report.id);
  assert.equal(restored.archivedAt, null);
  await restoreReport(owner, report.id);
  assert.deepEqual(audits.map(audit => audit.action), ["REPORT_ARCHIVED", "REPORT_RESTORED"]);
  assert.ok(audits.every(audit => audit.actorUserId === owner && audit.entityId === report.id));
  assert.ok(locks.every(values => values[0] === report.id && values[1] === owner));
});

test("missing and foreign reports cannot be archived, restored, deleted, or downloaded", async t => {
  const report = await fixture({ generatedById: otherOwner });
  const { records, audits } = database(t, [report]);
  for (const action of [archiveReport, restoreReport, deleteReport, getReportDownload]) {
    await assert.rejects(action(owner, report.id), error => error.statusCode === 404);
    await assert.rejects(action(owner, "44444444-4444-4444-8444-444444444444"), error => error.statusCode === 404);
  }
  assert.equal(records.size, 1);
  assert.equal(audits.length, 0);
  assert.equal(await fs.readFile(report.storagePath, "utf8"), "test report bytes");
});

test("generating reports reject mutations before changing records or files", async t => {
  const report = await fixture({ status: "GENERATING" });
  const { records, audits } = database(t, [report]);
  for (const action of [archiveReport, restoreReport, deleteReport]) {
    await assert.rejects(action(owner, report.id), error => error.statusCode === 409);
  }
  assert.equal(records.get(report.id).archivedAt, null);
  assert.equal(audits.length, 0);
  assert.equal(await fs.readFile(report.storagePath, "utf8"), "test report bytes");
});

test("delete removes active and archived report copies and records, retaining the audit", async t => {
  const active = await fixture();
  const archived = await fixture({ archivedAt: new Date() });
  const { records, audits } = database(t, [active, archived]);
  for (const report of [active, archived]) {
    await deleteReport(owner, report.id);
    assert.equal(records.has(report.id), false);
    await assert.rejects(fs.access(report.storagePath), { code: "ENOENT" });
    await assert.rejects(getReportDownload(owner, report.id), error => error.statusCode === 404);
  }
  assert.deepEqual(audits.map(audit => audit.action), ["REPORT_DELETED", "REPORT_DELETED"]);
  assert.equal(audits[0].newValues.fileName, active.fileName);
});

test("delete tolerates missing report files and failed reports without a file", async t => {
  const report = await fixture();
  await fs.unlink(report.storagePath);
  const failed = await fixture({ status: "FAILED", storagePath: null, fileName: null });
  const { records, audits } = database(t, [report, failed]);
  await deleteReport(owner, report.id);
  await deleteReport(owner, failed.id);
  assert.equal(records.size, 0);
  assert.equal(audits.length, 2);
});

test("deleting one report never removes a file referenced by another staff member", async t => {
  const report = await fixture();
  const other = await fixture({ generatedById: otherOwner, storagePath: report.storagePath, fileName: report.fileName });
  const { records } = database(t, [report, other]);
  await deleteReport(owner, report.id);
  assert.equal(records.has(report.id), false);
  assert.equal(records.has(other.id), true);
  assert.equal(await fs.readFile(report.storagePath, "utf8"), "test report bytes");
});

test("concurrent deletion of shared report copies removes the last file exactly once", async t => {
  const first = await fixture();
  const second = await fixture({ storagePath: first.storagePath, fileName: first.fileName });
  const { records, audits, pathLocks } = database(t, [first, second]);
  const originalUnlink = fs.unlink;
  const unlink = replace(t, fs, "unlink", async candidate => originalUnlink(candidate));
  await Promise.all([deleteReport(owner, first.id), deleteReport(owner, second.id)]);
  assert.equal(records.size, 0);
  assert.deepEqual(pathLocks, [first.storagePath, first.storagePath]);
  assert.equal(audits.length, 2);
  assert.equal(unlink.mock.calls.length, 1);
  await assert.rejects(fs.access(first.storagePath), { code: "ENOENT" });
});

test("invalid stored paths cannot delete a directory, external file or mismatched filename", async t => {
  const outside = path.join(directory, "outside.txt");
  await fs.writeFile(outside, "outside sentinel");
  const external = await fixture({ storagePath: outside, fileName: "outside.txt" });
  const root = await fixture({ storagePath: exportsDirectory, fileName: "exports" });
  const mismatch = await fixture({ fileName: "not-the-stored-file.xlsx" });
  const { records, audits } = database(t, [external, root, mismatch]);
  for (const report of [external, root, mismatch]) {
    await assert.rejects(deleteReport(owner, report.id), error => error.statusCode === 400);
    assert.equal(records.has(report.id), true);
  }
  assert.equal(audits.length, 0);
  assert.equal(await fs.readFile(outside, "utf8"), "outside sentinel");
});

test("linked parent paths cannot escape the managed export directory", async t => {
  const report = await fixture();
  const retainedFile = report.storagePath;
  report.storagePath = path.join(exportsDirectory, "linked-parent", report.fileName);
  const { records, audits } = database(t, [report]);
  const original = fs.realpath;
  replace(t, fs, "realpath", async candidate => candidate === path.dirname(report.storagePath)
    ? path.join(directory, "outside-parent")
    : original(candidate));
  await assert.rejects(deleteReport(owner, report.id), error => error.statusCode === 400);
  assert.equal(records.has(report.id), true);
  assert.equal(audits.length, 0);
  assert.equal(await fs.readFile(retainedFile, "utf8"), "test report bytes");
});

test("file removal failures and audit failures retain the report and allow retry", async t => {
  const report = await fixture();
  const { records, audits } = database(t, [report]);
  const originalUnlink = fs.unlink;
  const unlink = replace(t, fs, "unlink", async () => { throw Object.assign(new Error("fixture file busy"), { code: "EACCES" }); });
  await assert.rejects(deleteReport(owner, report.id), error => error.statusCode === 503);
  assert.equal(records.has(report.id), true);
  assert.equal(audits.length, 0);
  assert.equal(await fs.readFile(report.storagePath, "utf8"), "test report bytes");
  fs.unlink = originalUnlink;
  await deleteReport(owner, report.id);
  assert.equal(records.has(report.id), false);
  assert.equal(audits.length, 1);
  assert.equal(unlink.mock.calls.length, 1);
});

test("audit failure leaves archive state and report file unchanged", async t => {
  const report = await fixture();
  const { records, audits } = database(t, [report], { auditFailure: true });
  await assert.rejects(archiveReport(owner, report.id), /fixture audit failure/u);
  await assert.rejects(deleteReport(owner, report.id), /fixture audit failure/u);
  assert.equal(records.get(report.id).archivedAt, null);
  assert.equal(audits.length, 0);
  assert.equal(await fs.readFile(report.storagePath, "utf8"), "test report bytes");
});

test("a commit failure after file removal reports the partial result and supports retry", async t => {
  const report = await fixture();
  const options = { commitFailure: true };
  const { records, audits } = database(t, [report], options);
  await assert.rejects(deleteReport(owner, report.id), error => error.statusCode === 503 && /file was removed.*Retry/iu.test(error.message));
  assert.equal(records.has(report.id), true);
  assert.equal(audits.length, 0);
  await assert.rejects(fs.access(report.storagePath), { code: "ENOENT" });
  options.commitFailure = false;
  await deleteReport(owner, report.id);
  assert.equal(records.has(report.id), false);
  assert.equal(audits.length, 1);
});

after(async () => {
  // Every target is a direct child of the isolated directory created above.
  for (const file of await fs.readdir(exportsDirectory)) await fs.unlink(path.join(exportsDirectory, file));
  await fs.rmdir(exportsDirectory);
  for (const file of await fs.readdir(directory)) await fs.unlink(path.join(directory, file));
  await fs.rmdir(directory);
});
