import assert from "node:assert/strict";
import {
  dispatchPendingSms,
  failStaleProcessingSms,
  normalizePhilippineMobileNumber,
  sendPhilSms,
} from "../../src/services/smsService.js";

const config = {
  isConfigured: true,
  apiToken: "test-token",
  senderId: "EOPD",
  apiBaseUrl: "https://app.philsms.com/api/v3",
  requestTimeoutMs: 1_000,
};

assert.equal(normalizePhilippineMobileNumber("0917 123 4567"), "639171234567");
assert.equal(normalizePhilippineMobileNumber("+639171234567"), "639171234567");
assert.equal(normalizePhilippineMobileNumber("9171234567"), "639171234567");
assert.throws(
  () => normalizePhilippineMobileNumber("0212345678"),
  /valid Philippine mobile number/,
);

let capturedRequest;
const success = await sendPhilSms({
  recipient: "09171234567",
  message: "Your turn is near.",
  config,
  fetchImpl: async (url, options) => {
    capturedRequest = { url, options };
    return {
      ok: true,
      status: 200,
      json: async () => ({ status: "success", data: { uid: "sms-123" } }),
    };
  },
});

assert.equal(capturedRequest.url, "https://app.philsms.com/api/v3/sms/send");
assert.equal(capturedRequest.options.headers.Authorization, "Bearer test-token");
assert.deepEqual(JSON.parse(capturedRequest.options.body), {
  recipient: "639171234567",
  sender_id: "EOPD",
  type: "plain",
  message: "Your turn is near.",
});
assert.equal(success.providerMessageId, "sms-123");

const storedNotification = {
  id: "notification-1",
  recipient: "09171234567",
  message: "Your turn is near.",
  status: "PENDING",
  createdAt: new Date(),
};
const updates = [];
const fakeClient = {
  notification: {
    findMany: async () => [storedNotification],
    updateMany: async ({ where, data }) => {
      if (where.status === "PROCESSING") return { count: 0 };
      assert.equal(where.status, "PENDING");
      updates.push(data);
      storedNotification.status = "PROCESSING";
      return { count: 1 };
    },
    update: async ({ data }) => {
      updates.push(data);
      Object.assign(storedNotification, data);
      return storedNotification;
    },
  },
};

const dispatch = await dispatchPendingSms({
  client: fakeClient,
  config,
  fetchImpl: async () => ({
    ok: true,
    status: 200,
    json: async () => ({ status: "success", data: { uid: "sms-456" } }),
  }),
});
assert.deepEqual(dispatch, {
  claimed: 1,
  sent: 1,
  failed: 0,
  disabled: false,
});
assert.equal(storedNotification.status, "SENT");
assert.equal(storedNotification.providerMessageId, "sms-456");
assert.equal(updates[0].status, "PROCESSING");

let staleRecovery;
await failStaleProcessingSms({
  requestTimeoutMs: 10_000,
  now: new Date("2026-09-24T12:00:00.000Z"),
  client: {
    notification: {
      updateMany: async (input) => {
        staleRecovery = input;
        return { count: 1 };
      },
    },
  },
});
assert.equal(staleRecovery.where.status, "PROCESSING");
assert.equal(
  staleRecovery.where.OR[1].lastAttemptAt.lt.toISOString(),
  "2026-09-24T11:59:00.000Z",
);
assert.equal(staleRecovery.data.status, "FAILED");

await assert.rejects(
  sendPhilSms({
    recipient: "09171234567",
    message: "Cancellation notice",
    config,
    fetchImpl: async () => ({
      ok: false,
      status: 422,
      json: async () => ({ status: "error", message: "Invalid sender ID" }),
    }),
  }),
  /Invalid sender ID/,
);

console.log("PhilSMS formatting, API contract, and outbox dispatch are correct.");
