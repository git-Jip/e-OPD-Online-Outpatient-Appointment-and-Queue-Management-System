import assert from "node:assert/strict";
import test from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-32-characters";
process.env.STORAGE_DRIVER = "local";
const { validatePriorityDocument, storePriorityDocument, readPriorityDocument, removePriorityDocument, priorityDocumentMetadata } = await import("../../src/services/priorityDocumentStorageService.js");

function file(mimetype, buffer) { return { mimetype, buffer, originalname: "../priority-id.html", size: buffer.length }; }

test("priority evidence accepts PDF, JPEG and PNG signatures and rejects disguised content", () => {
  for (const [mime, buffer] of [
    ["application/pdf", Buffer.from("%PDF-1.4\nTest")],
    ["image/jpeg", Buffer.from([255, 216, 255, 224])],
    ["image/png", Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])],
  ]) assert.doesNotThrow(() => validatePriorityDocument(file(mime, buffer)));
  assert.throws(() => validatePriorityDocument(file("application/pdf", Buffer.from("<script>fake</script>"))), /valid PDF, JPG, or PNG/);
  assert.throws(() => validatePriorityDocument(file("text/html", Buffer.from("%PDF-1.4"))), /valid PDF, JPG, or PNG/);
});

test("priority evidence enforces the five megabyte limit", () => {
  assert.throws(() => validatePriorityDocument({ ...file("application/pdf", Buffer.from("%PDF-")), size: 5 * 1024 * 1024 + 1 }), /5 MB or smaller/);
});

test("private storage keeps bytes, normalizes the download name and hides its storage path", async () => {
  const input = file("application/pdf", Buffer.from("%PDF-1.4\nTest ID"));
  const stored = await storePriorityDocument(input);
  try {
    assert.equal(stored.documentFileName, "priority-id.pdf");
    assert.deepEqual(await readPriorityDocument(stored.documentStoragePath), input.buffer);
    assert.deepEqual(priorityDocumentMetadata(stored), { fileName: "priority-id.pdf", mimeType: "application/pdf", fileSize: input.size });
    await assert.rejects(readPriorityDocument("../package.json"), /Priority ID not found/);
  } finally { await removePriorityDocument(stored.documentStoragePath); }
  await assert.rejects(readPriorityDocument(stored.documentStoragePath), /Priority ID not found/);
});
