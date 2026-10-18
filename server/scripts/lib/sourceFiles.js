import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";

const within = (root, candidate) => {
  const relative = path.relative(root, candidate);
  return relative !== "" && relative !== ".."
    && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

export async function resolvePrivatePath(value, repositoryRoot) {
  if (!path.isAbsolute(value) || value.startsWith("\\\\")) {
    throw new Error("Private manifest path must be local and outside the repository");
  }
  const repository = await fs.realpath(repositoryRoot);
  const parent = await fs.realpath(path.dirname(value));
  if (parent === repository || within(repository, parent)) {
    throw new Error("Private manifest path must be local and outside the repository");
  }
  return path.join(parent, path.basename(value));
}

export async function verifyLocalMedicalDocument(storagePath, expectedSize, storageRoot) {
  const unverified = { fileVerified: false, fileFingerprint: null };
  if (!storagePath || expectedSize == null || !storageRoot
    || !path.isAbsolute(storagePath) || !path.isAbsolute(storageRoot)
    || storagePath.startsWith("\\\\") || storageRoot.startsWith("\\\\")) return unverified;
  try {
    const root = await fs.realpath(storageRoot);
    const candidate = path.resolve(storagePath);
    if (!within(path.resolve(storageRoot), candidate)) return unverified;
    const realFile = await fs.realpath(candidate);
    if (!within(root, realFile)) return unverified;
    const handle = await fs.open(realFile, "r");
    try {
      const before = await handle.stat();
      if (!before.isFile() || BigInt(before.size) !== BigInt(expectedSize)) return unverified;
      const digest = createHash("sha256");
      for await (const chunk of createReadStream(realFile, { fd: handle.fd, autoClose: false })) {
        digest.update(chunk);
      }
      const after = await handle.stat();
      if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) return unverified;
      return { fileVerified: true, fileFingerprint: digest.digest("hex") };
    } finally {
      await handle.close();
    }
  } catch {
    return unverified;
  }
}
