import assert from "node:assert/strict";
import test from "node:test";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createTestDatabase } from "./support/test-database.js";

test("backup restore accepts retired archives and rejects an authenticated historical dump before replacing live data", { timeout: 60000 }, async () => {
  const database = await createTestDatabase();
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "eopd-retired-backup-test-"));
  let prisma, historical;
  const previous = Object.fromEntries(["DATABASE_URL", "NODE_ENV", "BACKUP_DIRECTORY", "BACKUP_ENCRYPTION_KEY"].map(key => [key, process.env[key]]));
  try {
    process.env.DATABASE_URL = database.url;
    process.env.NODE_ENV = "test";
    process.env.BACKUP_DIRECTORY = directory;
    process.env.BACKUP_ENCRYPTION_KEY = "retirement-backup-fixture-only-key";
    ({ prisma } = await import("../../src/config/prisma.js"));
    const { createBackup, restoreBackup } = await import("../../src/services/backupService.js");
    const role = await prisma.role.findUniqueOrThrow({ where: { code: "ADMIN" } });
    const user = await prisma.user.create({ data: {
      roleId: role.id, email: "backup@retirement.invalid", termsVersion: "before-backup", termsAcceptedAt: new Date(),
    } });
    const actor = { actorUserId: user.id };
    const compatible = await createBackup(actor);
    assert.equal(compatible.status, "COMPLETED");
    await prisma.user.update({ where: { id: user.id }, data: { termsVersion: "after-backup" } });
    await restoreBackup(actor, compatible.id);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).termsVersion, "before-backup");
    assert.equal((await prisma.backupRecord.findUniqueOrThrow({ where: { id: compatible.id } })).status, "RESTORED");
    await assert.rejects(database.client.query('DELETE FROM "OfflineDevice"'), /OFFLINE_MODE_RETIRED/);

    // Construct a genuine old-format encrypted backup from the full historical
    // schema, using only this test's owned database and disposable encryption key.
    historical = await createTestDatabase({ beforeRetirement: true });
    const dumpPath = path.join(directory, "historical.dump");
    const pgDump = process.env.PG_DUMP_PATH ?? (process.platform === "win32"
      ? "C:\\Program Files\\PostgreSQL\\17\\bin\\pg_dump.exe" : "pg_dump");
    await promisify(execFile)(pgDump, ["--format=custom", "--no-owner", "--no-privileges", "--schema=public",
      "--file", dumpPath, "--dbname", historical.url], { windowsHide: true });
    const key = crypto.createHash("sha256").update(`e-opd-database-backup:${process.env.BACKUP_ENCRYPTION_KEY}`).digest();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([cipher.update(await fs.readFile(dumpPath)), cipher.final()]);
    const archive = Buffer.concat([Buffer.from("EOPDBAK1"), iv, cipher.getAuthTag(), encrypted]);
    const storagePath = path.join(directory, "historical.dump.enc");
    await fs.writeFile(storagePath, archive);
    const oldBackup = await prisma.backupRecord.create({ data: {
      fileName: "historical.dump.enc", storagePath, fileSize: BigInt(archive.length),
      checksum: crypto.createHash("sha256").update(archive).digest("hex"),
      status: "COMPLETED", createdById: user.id, completedAt: new Date(),
    } });
    await assert.rejects(restoreBackup(actor, oldBackup.id), error =>
      error.statusCode === 409 && /not compatible with the online-only system/.test(error.message));
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).termsVersion, "before-backup");
    assert.equal(await prisma.backupRecord.count(), 2);
    assert.deepEqual(await fs.readFile(storagePath), archive);
    assert.equal((await database.client.query(`SELECT count(*)::int AS count FROM pg_trigger
      WHERE tgname='OperationalOfflineArchive_readonly' AND tgenabled='A'`)).rows[0].count, 34);
  } finally {
    await prisma?.$disconnect();
    await historical?.close();
    await database.close();
    await fs.rm(directory, { recursive: true, force: true });
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
