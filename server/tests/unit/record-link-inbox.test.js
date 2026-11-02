import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { recordLinkQuerySchema, reviewDuplicateFlagSchema } from "../../src/common/validators/staffSchemas.js";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET = "test-only-jwt-secret-with-32-characters";
const { listRecordLinks, reviewDuplicateFlag } = await import("../../src/services/recordLinkInboxService.js");

test("unified inbox defaults to ten rows and validates bounded paging", () => {
  assert.deepEqual(recordLinkQuerySchema.parse({}), { status: "PENDING", pageSize: 10 });
  for (const input of [{ status: "ALL" }, { pageSize: 0 }, { pageSize: 51 }, { pageSize: 1.5 }, { search: "x".repeat(101) }]) {
    assert.equal(recordLinkQuerySchema.safeParse(input).success, false);
  }
});

test("duplicate decisions require physical ID, a supported decision and a meaningful bounded note", () => {
  const valid = { decision: "DIFFERENT_PATIENTS", physicalIdChecked: true, note: "  Separate people verified  " };
  assert.equal(reviewDuplicateFlagSchema.parse(valid).note, "Separate people verified");
  for (const patch of [{ decision: "APPROVED" }, { physicalIdChecked: false }, { physicalIdChecked: undefined }, { note: "  " }, { note: "x".repeat(501) }, { patientId: randomUUID() }]) {
    assert.equal(reviewDuplicateFlagSchema.safeParse({ ...valid, ...patch }).success, false);
  }
});

test("malformed and differently scoped unified cursors fail without database access", async () => {
  for (const cursor of ["bad-token", Buffer.from(JSON.stringify({ version: 1, id: randomUUID(), type: "POSSIBLE_DUPLICATE", requestedAt: new Date().toISOString(), status: "HISTORY", search: "" })).toString("base64url")]) {
    await assert.rejects(listRecordLinks({ status: "PENDING", cursor }), { statusCode: 400 });
  }
  await assert.rejects(reviewDuplicateFlag({ actorUserId: randomUUID() }, randomUUID(), { physicalIdChecked: false }), { statusCode: 400 });
});
