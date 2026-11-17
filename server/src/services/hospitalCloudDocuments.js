import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { Writable } from "node:stream";
import { decryptToStream } from "./offsiteBackupCrypto.js";
import { hospitalDocumentReferences } from "./hospitalBackupService.js";

const documentTables = ["MedicalRequest", "MedicalCertificate", "MedicalCertificateVersion", "PriorityRequest"];
const types = { ".pdf": "application/pdf", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png" };

export async function recoverHospitalCloudDocuments(client, manifest, source, key, storage, { bucket, migrationId, created }) {
  if (!/^[a-f0-9-]{36}$/.test(migrationId)) throw new Error("Invalid document migration identifier.");
  const originals = new Map(manifest.documents.map(file => [file.storagePath, file]));
  const references = await hospitalDocumentReferences(client);
  if (references.some(row => !originals.has(row.path))) throw new Error("A retained document is missing from the snapshot.");
  const mapped = new Map();
  for (const file of manifest.documents) {
    const extension = path.extname(file.storagePath).toLowerCase();
    const contentType = types[extension];
    if (!contentType) throw new Error("A document has an unsupported cloud storage format.");
    const chunks = [];
    await decryptToStream(path.join(source, file.name), () => new Writable({
      write(chunk, _encoding, done) { chunks.push(chunk); done(); },
    }), key, file);
    const bytes = Buffer.concat(chunks);
    const object = file.kinds.includes("priorityId")
      ? "priority-ids/" + randomUUID() + (extension === ".jpeg" ? ".jpg" : extension)
      : "medical-requests/migration-" + migrationId + "/" + randomUUID() + extension;
    const uploaded = await storage.upload(object, bytes, { contentType, upsert: false });
    if (uploaded.error) throw new Error("A private test document upload failed.");
    created.push(object);
    const downloaded = await storage.download(object);
    if (downloaded.error || !downloaded.data) throw new Error("An uploaded test document could not be read.");
    const verified = Buffer.from(await downloaded.data.arrayBuffer());
    if (verified.length !== file.plaintextSize || createHash("sha256").update(verified).digest("hex") !== file.plaintextSha256) {
      throw new Error("An uploaded test document did not match its encrypted snapshot.");
    }
    const destination = "supabase://" + bucket + "/" + object;
    for (const table of documentTables) {
      await client.query('UPDATE public."' + table + '" SET "documentStoragePath"=$1 WHERE "documentStoragePath"=$2',
        [destination, file.storagePath]);
    }
    mapped.set(destination, file);
  }
  const recovered = await hospitalDocumentReferences(client);
  if (recovered.length !== references.length || recovered.some(row => !mapped.has(row.path))) {
    throw new Error("Some current or retained document references were not migrated.");
  }
  return { files: manifest.documents.length, references: recovered.length };
}
