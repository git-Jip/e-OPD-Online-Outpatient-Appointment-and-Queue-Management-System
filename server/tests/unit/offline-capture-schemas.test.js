import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { offlineSignedCaptureSchema } from "../../src/common/validators/offlineCaptureSchemas.js";
import { validateOfflineCapturePayload } from "../../src/services/offlineActionStagingService.js";

test("signed one-event envelopes reject actor injection, unsupported versions and oversize proofs", () => {
  const input = { actionId: randomUUID(), deviceId: randomUUID(), grantId: randomUUID(), kind: "patient.registration",
    formatVersion: 1, capturedAt: "2026-10-19T01:00:00.000Z", payload: {}, signature: "A".repeat(86),
    grant: { v: 1, alg: "ES256", kid: "signing_v1", payload: "AAA", signature: "A".repeat(86) } };
  assert.equal(offlineSignedCaptureSchema.safeParse(input).success, true);
  for (const patch of [{ userId: randomUUID() }, { role: "ADMIN" }, { formatVersion: 2 }, { kind: "refund" }, { signature: "A".repeat(1000) },
    { grant: { ...input.grant, alg: "none" } }]) assert.equal(offlineSignedCaptureSchema.safeParse({ ...input, ...patch }).success, false);
  assert.throws(() => validateOfflineCapturePayload("diagnosis.draft", { diagnosis: "x".repeat(1001) }));
  assert.throws(() => validateOfflineCapturePayload("cash.capture", { method: "GCASH" }));
  assert.throws(() => validateOfflineCapturePayload("queue.history", { events: Array(129).fill({}) }));
});
