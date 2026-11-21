import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import test from "node:test";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { S3Client } from "@aws-sdk/client-s3";
import { doctorPictureMetadata } from "../../src/services/doctorPicturePresentation.js";

process.env.DOTENV_CONFIG_PATH = fileURLToPath(new URL("./missing-test-environment", import.meta.url));
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:1/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
process.env.STORAGE_DRIVER = "local";
process.env.EOPD_OFFSITE_BACKUP_RELEASE = "disabled";
process.env.R2_ACCOUNT_ID = "0".repeat(32);
process.env.R2_ACCESS_KEY_ID = "fixture-access";
process.env.R2_SECRET_ACCESS_KEY = "fixture-secret";
process.env.R2_PROFILE_PICTURE_BUCKET = "fixture-doctor-pictures";

const { normalizeDoctorPicture } = await import("../../src/services/doctorPictureImage.js");
const { maximumPictureBytes, putDoctorPicture, readDoctorPicture } =
  await import("../../src/services/doctorPictureStorage.js");
const { doctorPictureBackupBytes, validateRecoveredDoctorPictures } =
  await import("../../src/services/doctorPictureBackup.js");

function detailedImage(channels) {
  const pixels = Buffer.alloc(512 * 512 * channels);
  let seed = 123456789;
  for (let index = 0; index < pixels.length; index += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pixels[index] = seed >>> 24;
  }
  return sharp(pixels, { raw: { width: 512, height: 512, channels } }).png().toBuffer();
}

test("large portraits retain a 512-pixel square and discard source EXIF metadata", async () => {
  const input = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#658cba" } })
    .jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const output = await normalizeDoctorPicture({ buffer: input });
  const metadata = await sharp(output).metadata();
  assert.equal(metadata.format, "webp");
  assert.equal(metadata.width, 512);
  assert.equal(metadata.height, 512);
  assert.equal(metadata.exif, undefined);
});

test("small landscape and portrait photos stay square without enlargement", async () => {
  for (const [width, height] of [[96, 64], [96, 128], [256, 256], [800, 400]]) {
    const input = await sharp({ create: { width, height, channels: 3, background: "#658cba" } }).png().toBuffer();
    const output = await normalizeDoctorPicture({ buffer: input });
    const metadata = await sharp(output).metadata();
    assert.equal(metadata.width, Math.min(width, height, 512));
    assert.equal(metadata.height, Math.min(width, height, 512));
  }
});

test("detailed photos can exceed the old 32 KB ceiling without losing resolution", async () => {
  const output = await normalizeDoctorPicture({ buffer: await detailedImage(3) });
  const metadata = await sharp(output).metadata();
  assert.equal(metadata.width, 512);
  assert.equal(metadata.height, 512);
  assert.ok(output.length > 32 * 1024);
  assert.ok(output.length <= 256 * 1024);
  assert.equal(maximumPictureBytes, 256 * 1024);
});

test("photos over the saved-image budget are rejected instead of silently degraded", async () => {
  await assert.rejects(normalizeDoctorPicture({ buffer: await detailedImage(4) }),
    (error) => error.statusCode === 400 && /too detailed/i.test(error.message));
});

test("invalid, tiny, animated, and oversized uploads remain rejected", async () => {
  const tiny = await sharp({ create: { width: 16, height: 16, channels: 3, background: "white" } }).png().toBuffer();
  const frames = Buffer.alloc(64 * 128 * 3);
  frames.fill(255, 0, 64 * 64 * 3);
  const animation = await sharp(frames, {
    raw: { width: 64, height: 128, pageHeight: 64, channels: 3 },
  }).webp({ loop: 0, delay: [100, 100] }).toBuffer();
  assert.equal((await sharp(animation).metadata()).pages, 2);
  for (const buffer of [Buffer.from("<svg/>"), tiny, animation, Buffer.alloc(5 * 1024 * 1024 + 1)]) {
    await assert.rejects(normalizeDoctorPicture({ buffer }), (error) => error.statusCode === 400);
  }
});

test("photo presentation reports stored dimensions and keeps legacy dimensions readable", () => {
  assert.equal(doctorPictureMetadata({ id: "doctor" }), null);
  for (const width of [64, 256, 512]) {
    const result = doctorPictureMetadata({ id: "doctor", profilePictureRevision: 3,
      profilePicture: { width, height: width, objectKey: "private-key" } });
    assert.deepEqual(result, { doctorId: "doctor", revision: 3, width, height: width, mimeType: "image/webp" });
  }
  assert.equal(doctorPictureMetadata({ id: "doctor", profilePicture: {} }).width, 256);
});

test("storage and backup retain larger photos and legacy photos without re-encoding", async (context) => {
  const objects = new Map();
  context.mock.method(S3Client.prototype, "send", async (command) => {
    const key = command.input.Key;
    if (command.constructor.name === "PutObjectCommand") {
      objects.set(key, command.input.Body);
      return {};
    }
    assert.equal(command.constructor.name, "GetObjectCommand");
    const bytes = objects.get(key);
    return { Body: Readable.from([bytes]), ContentLength: bytes.length };
  });
  const legacy = await sharp({ create: { width: 256, height: 256, channels: 3, background: "white" } }).webp().toBuffer();
  for (const [index, bytes] of [legacy, await normalizeDoctorPicture({ buffer: await detailedImage(3) })].entries()) {
    const { width, height } = await sharp(bytes).metadata();
    const reference = {
      bucket: "fixture-doctor-pictures",
      objectKey: "doctor-profile-pictures/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-22222222222" + index + ".webp",
      width, height, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"),
    };
    await putDoctorPicture(reference, bytes);
    assert.deepEqual(await readDoctorPicture(reference), bytes);
    assert.deepEqual(await doctorPictureBackupBytes(reference), bytes);
    assert.equal(validateRecoveredDoctorPictures({ doctorPictures: [{
      doctorId: "doctor", ...reference, plaintextSize: bytes.length, plaintextSha256: reference.sha256,
    }] }, [{ doctorId: "doctor", picture: reference }]), 1);
  }
  const reference = { bucket: "fixture-doctor-pictures",
    objectKey: "doctor-profile-pictures/11111111-1111-4111-8111-111111111111/33333333-3333-4333-8333-333333333333.webp" };
  await assert.rejects(putDoctorPicture(reference, Buffer.alloc(256 * 1024 + 1)),
    (error) => error.statusCode === 400);
});
