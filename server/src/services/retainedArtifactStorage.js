import fs from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { env } from "../config/env.js";
import { AppError } from "../common/utils/AppError.js";

export const isCloudArtifactPath = value => typeof value === "string" && value.startsWith("supabase://");

export function createRetainedArtifactStorage({ bucket, storage, cloudEnabled }) {
  function objectKey(kind, storagePath, record) {
    if (!["reports", "backups"].includes(kind) || !record?.fileName ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$/.test(record.fileName)) {
      throw new AppError("The saved file path is invalid.", 400);
    }
    const prefix = `supabase://${bucket}/${kind}/`;
    if (!storagePath.startsWith(prefix)) throw new AppError("The saved file path is invalid.", 400);
    const parts = storagePath.slice(prefix.length).split("/");
    if (parts.length === 2 && /^migration-[a-f0-9-]{36}$/.test(parts[0])) parts.shift();
    const name = parts[0];
    if (parts.length !== 1 || (name !== record.fileName && name !== `${record.id}-${record.fileName}`)) {
      throw new AppError("The saved file path is invalid.", 400);
    }
    return storagePath.slice(`supabase://${bucket}/`.length);
  }

  return {
    validate: objectKey,
    async read(kind, storagePath, record) {
      const key = objectKey(kind, storagePath, record);
      const { data, error } = await storage().download(key);
      if (error || !data) throw new AppError("The saved file is currently unavailable.", 503);
      return Buffer.from(await data.arrayBuffer());
    },
    async remove(kind, storagePath, record) {
      const key = objectKey(kind, storagePath, record);
      const { error } = await storage().remove([key]);
      if (error) throw new AppError("The saved file could not be removed. Try again.", 503);
    },
    async store(kind, localPath, record, contentType) {
      if (!cloudEnabled()) return localPath;
      const name = path.basename(localPath);
      const storagePath = `supabase://${bucket}/${kind}/${name}`;
      const key = objectKey(kind, storagePath, record);
      const bytes = await fs.readFile(localPath);
      const { error } = await storage().upload(key, bytes, { contentType, upsert: false, cacheControl: "0" });
      if (error) throw new AppError("The generated file could not be saved. Try again.", 503);
      return storagePath;
    },
  };
}

let client;
export const retainedArtifactStorage = createRetainedArtifactStorage({
  bucket: env.SUPABASE_STORAGE_BUCKET,
  cloudEnabled: () => env.STORAGE_DRIVER === "supabase",
  storage: () => {
    client ??= createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    return client.storage.from(env.SUPABASE_STORAGE_BUCKET);
  },
});
