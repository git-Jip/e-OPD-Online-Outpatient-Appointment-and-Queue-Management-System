import crypto from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

const magic = Buffer.from("EOPDOFF1", "ascii");
const ivLength = 12;
const tagLength = 16;
const headerLength = magic.length + ivLength;

function encryptionKey(secret) {
  return crypto.createHash("sha256").update(`e-opd-offsite-v1:${secret}`).digest();
}

async function digestFile(filePath) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest("hex");
}

export async function encryptToFile(source, destinationPath, secret) {
  const iv = crypto.randomBytes(ivLength);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(secret), iv);
  const plaintextHash = crypto.createHash("sha256");
  let plaintextSize = 0;
  const measurePlaintext = new Transform({
    transform(chunk, _encoding, callback) {
      plaintextHash.update(chunk);
      plaintextSize += chunk.length;
      callback(null, chunk);
    },
  });

  await fs.writeFile(destinationPath, Buffer.concat([magic, iv]), {
    flag: "wx",
    mode: 0o600,
  });
  try {
    await pipeline(
      source,
      measurePlaintext,
      cipher,
      createWriteStream(destinationPath, { flags: "a", mode: 0o600 }),
    );
    await fs.appendFile(destinationPath, cipher.getAuthTag(), { flush: true });
    const stat = await fs.stat(destinationPath);
    return {
      plaintextSha256: plaintextHash.digest("hex"),
      plaintextSize,
      encryptedSha256: await digestFile(destinationPath),
      encryptedSize: stat.size,
    };
  } catch (error) {
    await fs.unlink(destinationPath).catch(() => {});
    throw error;
  }
}

export async function decryptToStream(
  encryptedPath,
  openDestination,
  secret,
  expected,
) {
  const stat = await fs.stat(encryptedPath);
  if (stat.size < headerLength + tagLength) {
    throw new Error("Offsite backup is truncated.");
  }
  if (expected?.encryptedSize != null && stat.size !== expected.encryptedSize) {
    throw new Error("Offsite backup encrypted size mismatch.");
  }
  if (expected?.encryptedSha256) {
    const actual = await digestFile(encryptedPath);
    if (actual !== expected.encryptedSha256) {
      throw new Error("Offsite backup checksum mismatch.");
    }
  }

  const handle = await fs.open(encryptedPath, "r");
  const header = Buffer.alloc(headerLength);
  const tag = Buffer.alloc(tagLength);
  try {
    const headerRead = await handle.read(header, 0, header.length, 0);
    const tagRead = await handle.read(tag, 0, tag.length, stat.size - tagLength);
    if (headerRead.bytesRead !== headerLength || tagRead.bytesRead !== tagLength) {
      throw new Error("Offsite backup is truncated.");
    }
  } finally {
    await handle.close();
  }
  if (!header.subarray(0, magic.length).equals(magic)) {
    throw new Error("Offsite backup format mismatch.");
  }
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    encryptionKey(secret),
    header.subarray(magic.length),
  );
  decipher.setAuthTag(tag);
  const plaintextHash = crypto.createHash("sha256");
  let plaintextSize = 0;
  const measurePlaintext = new Transform({
    transform(chunk, _encoding, callback) {
      plaintextHash.update(chunk);
      plaintextSize += chunk.length;
      callback(null, chunk);
    },
  });

  await pipeline(
    stat.size === headerLength + tagLength
      ? Readable.from([])
      : createReadStream(encryptedPath, {
          start: headerLength,
          end: stat.size - tagLength - 1,
        }),
    decipher,
    measurePlaintext,
    openDestination(),
  );
  const actualSha256 = plaintextHash.digest("hex");
  if (
    (expected?.plaintextSha256 && expected.plaintextSha256 !== actualSha256) ||
    (expected?.plaintextSize != null && expected.plaintextSize !== plaintextSize)
  ) {
    throw new Error("Offsite backup plaintext mismatch.");
  }
  return { plaintextSha256: actualSha256, plaintextSize };
}

export async function decryptToFile(encryptedPath, destinationPath, secret, expected) {
  let created = false;
  try {
    return await decryptToStream(encryptedPath, () => {
      const destination = createWriteStream(destinationPath, { flags: "wx", mode: 0o600 });
      destination.once("open", () => { created = true; });
      return destination;
    }, secret, expected);
  } catch (error) {
    if (created) await fs.unlink(destinationPath).catch(() => {});
    throw error;
  }
}
