import { OFFLINE_ACTIONS, canonicalJson } from "../../../shared/offlineProtocol.js";

const encoder = new TextEncoder();

export const offlineActionDependencies = (action) => [action?.payload?.historyActionId, action?.payload?.billActionId]
  .filter((value, index, values) => typeof value === "string" && values.indexOf(value) === index);

async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(canonicalJson(value)));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const offlineActionDigest = (action) => digest(action);
export const offlinePayloadDigest = (payload) => digest(payload);

// Domain capture handlers call this only after the user has committed a local
// action. Identity, time and payload become one immutable encrypted record.
export async function enqueueOfflineAction(session, { kind, payload, capturedAt = new Date().toISOString() }) {
  if (!session || !session.identity?.deviceId || !session.grantId || !session.actionKinds?.includes(kind)
      || !OFFLINE_ACTIONS[session.role]?.includes(kind)) {
    throw new Error("This clinic action is not allowed by the prepared offline authority.");
  }
  const action = {
    actionId: crypto.randomUUID(), deviceId: session.identity.deviceId, grantId: session.grantId,
    kind, formatVersion: 1, capturedAt, payload,
  };
  const contentDigest = await offlineActionDigest(action);
  await session.saveCapture(action, { contentDigest });
  return { actionId: action.actionId, kind, capturedAt, contentDigest, saved: true };
}
