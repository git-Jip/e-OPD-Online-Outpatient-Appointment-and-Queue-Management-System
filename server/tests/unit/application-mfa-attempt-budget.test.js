import assert from "node:assert/strict";
import test from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL ??= "postgresql://placeholder:placeholder@127.0.0.1:5432/placeholder";
process.env.JWT_SECRET ??= "test-only-jwt-secret-with-32-characters";

const { reserveApplicationMfaAttempt } = await import("../../src/security/applicationMfaAttemptBudget.js");

test("MFA account budget uses one atomic database upsert and rejects the ninth attempt", async () => {
  let count = 0;
  const blockedAudits = [];
  const database = {
    async $queryRaw(strings, ...values) {
      const sql = strings.join("?");
      assert.match(sql, /ON CONFLICT \("userId"\) DO UPDATE/);
      assert.match(sql, /CURRENT_TIMESTAMP - INTERVAL '15 minutes'/);
      assert.equal(values[0], "9e35460d-c020-4d1a-9344-6967c25e4b64");
      count += 1;
      return [{ attemptCount: Math.min(count, 9) }];
    },
  };
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await reserveApplicationMfaAttempt("9e35460d-c020-4d1a-9344-6967c25e4b64", database);
  }
  await assert.rejects(
    reserveApplicationMfaAttempt("9e35460d-c020-4d1a-9344-6967c25e4b64", database,
      async (attemptCount) => blockedAudits.push(attemptCount)),
    (error) => error.statusCode === 429 && error.details?.code === "MFA_ATTEMPT_LIMIT",
  );
  assert.deepEqual(blockedAudits, [9]);
});

test("MFA attempt accounting fails closed if the database is unavailable", async () => {
  await assert.rejects(
    reserveApplicationMfaAttempt("9e35460d-c020-4d1a-9344-6967c25e4b64", {
      $queryRaw: async () => { throw new Error("database unavailable"); },
    }),
    /database unavailable/,
  );
});
