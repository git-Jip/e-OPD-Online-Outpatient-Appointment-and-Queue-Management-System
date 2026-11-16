import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { AppError } from "../common/utils/AppError.js";
import { env } from "../config/env.js";

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const supabasePrefix = "supabase://";

export const medicalRequestDocumentDirectory = path.resolve(
  currentDirectory,
  "..",
  "..",
  "storage",
  "medical-requests",
);

let supabaseClient;

function getSupabaseClient() {
  if (!supabaseClient) {
    supabaseClient = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: {
        persistSession: false,
      },
    });
  }

  return supabaseClient;
}

function isLocalStoragePath(storagePath) {
  if (!storagePath || storagePath.startsWith(supabasePrefix)) {
    return false;
  }

  const resolvedPath = path.resolve(storagePath);
  return resolvedPath.startsWith(`${medicalRequestDocumentDirectory}${path.sep}`);
}

function resolveLocalStoragePath(storagePath, localDirectory = medicalRequestDocumentDirectory) {
  const resolvedPath = path.resolve(storagePath ?? "");

  if (!resolvedPath.startsWith(`${path.resolve(localDirectory)}${path.sep}`)) {
    throw new AppError("The medical request document path is invalid.", 404);
  }

  return resolvedPath;
}

function fileExtension(file) {
  const extension = path.extname(file.originalname).toLowerCase();

  if (extension && [".pdf", ".jpg", ".jpeg", ".png"].includes(extension)) {
    return extension;
  }

  const extensionByType = {
    "application/pdf": ".pdf",
    "image/jpeg": ".jpg",
    "image/png": ".png",
  };

  return extensionByType[file.mimetype] ?? "";
}

function supabaseStoragePath(objectPath) {
  return `${supabasePrefix}${env.SUPABASE_STORAGE_BUCKET}/${objectPath}`;
}

function parseSupabaseStoragePath(storagePath) {
  if (!storagePath?.startsWith(supabasePrefix)) {
    return null;
  }

  const pathWithoutPrefix = storagePath.slice(supabasePrefix.length);
  const [bucket, ...objectParts] = pathWithoutPrefix.split("/");
  const objectPath = objectParts.join("/");

  if (!bucket || !objectPath) {
    throw new AppError("The Supabase medical document path is invalid.", 404);
  }

  return { bucket, objectPath };
}

async function storeLocalDocument(file) {
  await fs.mkdir(medicalRequestDocumentDirectory, { recursive: true });
  return {
    storagePath: file.path,
  };
}

async function storeSupabaseDocument(requestId, file) {
  const fileBuffer = await fs.readFile(file.path);
  const objectPath = [
    "medical-requests",
    requestId,
    `${crypto.randomUUID()}${fileExtension(file)}`,
  ].join("/");
  const client = getSupabaseClient();
  let uploadResult;

  try {
    uploadResult = await client.storage
      .from(env.SUPABASE_STORAGE_BUCKET)
      .upload(objectPath, fileBuffer, {
        contentType: file.mimetype,
        upsert: false,
      });
  } finally {
    await deleteMedicalRequestDocument(file.path);
  }

  if (uploadResult.error) {
    throw new AppError(
      "Unable to upload the medical request document to Supabase Storage.",
      502,
    );
  }

  return {
    storagePath: supabaseStoragePath(objectPath),
  };
}

export async function storeMedicalRequestDocument(requestId, file) {
  if (env.STORAGE_DRIVER === "supabase") {
    return storeSupabaseDocument(requestId, file);
  }

  return storeLocalDocument(file);
}

export async function deleteMedicalRequestDocument(storagePath) {
  if (!storagePath) {
    return;
  }

  const supabasePath = parseSupabaseStoragePath(storagePath);

  if (supabasePath) {
    const client = getSupabaseClient();
    await client.storage
      .from(supabasePath.bucket)
      .remove([supabasePath.objectPath])
      .catch(() => {});
    return;
  }

  if (isLocalStoragePath(storagePath)) {
    await fs.unlink(path.resolve(storagePath)).catch(() => {});
  }
}

async function getLocalDocument(storagePath, localDirectory) {
  const resolvedPath = resolveLocalStoragePath(storagePath, localDirectory);

  try {
    return {
      body: await fs.readFile(resolvedPath),
    };
  } catch {
    throw new AppError(
      "The medical request document file is no longer available.",
      404,
    );
  }
}

async function getSupabaseDocument(storagePath) {
  const supabasePath = parseSupabaseStoragePath(storagePath);

  if (!supabasePath) {
    throw new AppError("The Supabase medical document path is invalid.", 404);
  }

  const client = getSupabaseClient();
  const { data, error } = await client.storage
    .from(supabasePath.bucket)
    .createSignedUrl(
      supabasePath.objectPath,
      env.SUPABASE_SIGNED_URL_TTL_SECONDS,
    );

  if (error || !data?.signedUrl) {
    throw new AppError(
      "Unable to create a secure download link for this medical request document.",
      502,
    );
  }

  const response = await fetch(data.signedUrl);

  if (!response.ok) {
    throw new AppError(
      "Unable to download this medical request document from storage.",
      502,
    );
  }

  return {
    body: Buffer.from(await response.arrayBuffer()),
  };
}

export async function getMedicalRequestDocument(storagePath, { localDirectory } = {}) {
  if (storagePath?.startsWith(supabasePrefix)) {
    return getSupabaseDocument(storagePath);
  }

  return getLocalDocument(storagePath, localDirectory);
}
