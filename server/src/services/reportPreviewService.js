import crypto from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { env } from "../config/env.js";
import { AppError } from "../common/utils/AppError.js";

const maxSnapshotBytes = 8 * 1024 * 1024;
const maxTokenLength = 900_000;
const previewLifetimeMs = 30 * 60 * 1000;
const signature = payload => crypto.createHmac("sha256", env.JWT_SECRET)
  .update(`eopd-report-preview-v1\n${payload}`).digest();

// The owner-bound token travels only in request bodies and browser memory.
// It preserves the exact preview for both export formats without saving a job,
// file, cache entry, or patient rows in the audit trail.
export function signReportPreview(userId, report, now = Date.now()) {
  const serialized = JSON.stringify({ userId, expiresAt: now + previewLifetimeMs, report });
  if (Buffer.byteLength(serialized) > maxSnapshotBytes) {
    throw new AppError("This report is too large to preview. Choose a shorter time period.", 400);
  }
  const payload = gzipSync(serialized).toString("base64url");
  const token = `${payload}.${signature(payload).toString("base64url")}`;
  if (token.length > maxTokenLength) {
    throw new AppError("This report is too large to preview. Choose a shorter time period.", 400);
  }
  return token;
}

export function readReportPreview(userId, token, now = Date.now()) {
  try {
    if (typeof token !== "string" || token.length > maxTokenLength) throw new Error("Invalid token.");
    const [payload, supplied, extra] = token.split(".");
    if (!payload || !supplied || extra) throw new Error("Invalid token.");
    const expected = signature(payload);
    const actual = Buffer.from(supplied, "base64url");
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) throw new Error("Invalid signature.");
    const snapshot = JSON.parse(gunzipSync(Buffer.from(payload, "base64url"), { maxOutputLength: maxSnapshotBytes }).toString());
    if (snapshot.userId !== userId || !Number.isFinite(snapshot.expiresAt) || snapshot.expiresAt <= now) {
      throw new Error("Unavailable preview.");
    }
    return snapshot.report;
  } catch {
    throw new AppError("This report preview has expired or is unavailable. Generate the report again.", 409);
  }
}
