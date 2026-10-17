import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import {
  decryptToFile,
  encryptToFile,
} from "../../src/services/offsiteBackupCrypto.js";

test("offsite backup encryption restores streamed content and rejects tampering", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "e-opd-crypto-test-"));
  const encrypted = path.join(directory, "backup.enc");
  const restored = path.join(directory, "restored.dump");
  const tampered = path.join(directory, "tampered.enc");
  const secret = "separate-offsite-key-with-at-least-32-characters";
  const content = Buffer.alloc(2 * 1024 * 1024, 0x5a);

  try {
    const metadata = await encryptToFile(
      Readable.from([content.subarray(0, 700_000), content.subarray(700_000)]),
      encrypted,
      secret,
    );
    assert.equal(metadata.plaintextSize, content.length);
    await decryptToFile(encrypted, restored, secret, metadata);
    assert.deepEqual(await fs.readFile(restored), content);

    const changed = await fs.readFile(encrypted);
    changed[changed.length - 20] ^= 0xff;
    await fs.writeFile(tampered, changed);
    await assert.rejects(
      decryptToFile(tampered, path.join(directory, "invalid.dump"), secret),
    );
    await assert.rejects(
      decryptToFile(encrypted, path.join(directory, "wrong-key.dump"), "wrong-key"),
    );
    await assert.rejects(fs.access(path.join(directory, "invalid.dump")));
    await assert.rejects(fs.access(path.join(directory, "wrong-key.dump")));
  } finally {
    const relative = path.relative(os.tmpdir(), directory);
    if (relative.startsWith("e-opd-crypto-test-") && !relative.includes(path.sep)) {
      await fs.rm(directory, { recursive: true, force: true });
    }
  }
});

test("offsite backup encryption handles an empty storage object", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "e-opd-crypto-test-"));
  try {
    const encrypted = path.join(directory, "empty.enc");
    const restored = path.join(directory, "empty.bin");
    const metadata = await encryptToFile(Readable.from([]), encrypted, "backup-key",);
    assert.equal(metadata.plaintextSize, 0);
    await decryptToFile(encrypted, restored, "backup-key", metadata);
    assert.equal((await fs.stat(restored)).size, 0);
  } finally {
    const relative = path.relative(os.tmpdir(), directory);
    if (relative.startsWith("e-opd-crypto-test-") && !relative.includes(path.sep)) {
      await fs.rm(directory, { recursive: true, force: true });
    }
  }
});
