import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { AppError } from "../common/utils/AppError.js";
import { env } from "../config/env.js";

const directory = fileURLToPath(new URL("../../storage/priority-ids/", import.meta.url));
const prefix = "priority-ids/";
let client;
const storage = () => {
  client ??= createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client.storage.from(env.SUPABASE_STORAGE_BUCKET);
};

export function validatePriorityDocument(file) {
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) throw new AppError("Priority IDs must be 5 MB or smaller.", 400);
  const bytes = file.buffer;
  const valid = Buffer.isBuffer(bytes) && (
    (file.mimetype === "application/pdf" && bytes.subarray(0, 5).toString() === "%PDF-") ||
    (file.mimetype === "image/jpeg" && bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) ||
    (file.mimetype === "image/png" && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
  );
  if (!valid) throw new AppError("Upload a valid PDF, JPG, or PNG priority ID.", 400);
}

export function priorityDocumentMetadata(request) {
  return request?.documentStoragePath ? {
    fileName: request.documentFileName,
    mimeType: request.documentMimeType,
    fileSize: request.documentFileSize,
  } : null;
}

export async function storePriorityDocument(file) {
  validatePriorityDocument(file);
  const extension = { "application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png" }[file.mimetype];
  const originalName = [...path.basename(file.originalname.replaceAll("\\", "/"))]
    .filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127).join("");
  const originalExtension = path.extname(originalName).toLowerCase();
  const downloadExtension = file.mimetype === "image/jpeg" && [".jpg", ".jpeg"].includes(originalExtension) ? originalExtension : extension;
  const downloadName = `${path.parse(originalName).name.slice(0, 240) || "priority-id"}${downloadExtension}`;
  const name = `${crypto.randomUUID()}${extension}`;
  let storagePath;
  if (env.STORAGE_DRIVER === "supabase") {
    const { error } = await storage().upload(`${prefix}${name}`, file.buffer, {
      contentType: file.mimetype, upsert: false,
    });
    if (error) throw new AppError("The priority ID could not be uploaded. Please try again.", 502);
    storagePath = `supabase://${env.SUPABASE_STORAGE_BUCKET}/${prefix}${name}`;
  } else {
    await fs.mkdir(directory, { recursive: true });
    storagePath = path.join(directory, name);
    await fs.writeFile(storagePath, file.buffer, { flag: "wx", mode: 0o600 });
  }
  return {
    documentStoragePath: storagePath,
    documentFileName: downloadName,
    documentMimeType: file.mimetype,
    documentFileSize: file.size,
  };
}

function location(storagePath, localDirectory = directory) {
  const remotePrefix = `supabase://${env.SUPABASE_STORAGE_BUCKET}/${prefix}`;
  if (storagePath?.startsWith(remotePrefix)) {
    const name = storagePath.slice(remotePrefix.length);
    if (/^[a-f0-9-]+\.(pdf|jpg|png)$/.test(name)) return { remote: `${prefix}${name}` };
  }
  const local = path.resolve(storagePath ?? "");
  if (path.dirname(local) === path.resolve(localDirectory) && /^[a-f0-9-]+\.(pdf|jpg|png)$/.test(path.basename(local))) return { local };
  throw new AppError("Priority ID not found.", 404);
}

export async function removePriorityDocument(storagePath) {
  if (!storagePath) return;
  const target = location(storagePath);
  if (target.remote) {
    const { error } = await storage().remove([target.remote]);
    if (error) throw new AppError("The unused priority ID could not be removed.", 502);
  } else {
    await fs.unlink(target.local).catch((error) => { if (error.code !== "ENOENT") throw error; });
  }
}

export async function readPriorityDocument(storagePath, { localDirectory } = {}) {
  const target = location(storagePath, localDirectory);
  if (target.remote) {
    const { data, error } = await storage().download(target.remote);
    if (error || !data) throw new AppError("Priority ID not found.", 404);
    return Buffer.from(await data.arrayBuffer());
  }
  try { return await fs.readFile(target.local); }
  catch (error) { if (error.code === "ENOENT") throw new AppError("Priority ID not found.", 404); throw error; }
}
