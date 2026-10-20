import { createHash } from "node:crypto";
import { AppError } from "../common/utils/AppError.js";

export const offlineReceiptStates = Object.freeze([
  "RECEIVED", "WAITING_DEPENDENCY", "NEEDS_REVIEW", "APPLIED", "RESOLVED",
]);
export const terminalOfflineReceiptStates = Object.freeze(["APPLIED", "RESOLVED"]);

export function assertOfflineReceiptTransition(from, to) {
  if (!offlineReceiptStates.includes(from) || !offlineReceiptStates.includes(to)
      || (terminalOfflineReceiptStates.includes(from) && to !== from)
      || (from !== "RECEIVED" && to === "RECEIVED")) {
    throw new AppError("The offline receipt cannot make this transition.", 409, {
      code: "OFFLINE_RECEIPT_STATE_CONFLICT",
    });
  }
}

// Version 1 uses sorted JSON object keys, unchanged array order and JSON number
// encoding. Reject non-JSON values instead of silently dropping evidence.
export function canonicalOfflinePayload(value) {
  const ancestors = new Set();
  let nodes = 0;
  function encode(item, depth) {
    if (++nodes > 5000 || depth > 16) throw new Error();
    if (item === null || typeof item === "boolean" || typeof item === "string") return JSON.stringify(item);
    if (typeof item === "number" && Number.isFinite(item)) return JSON.stringify(item);
    if (typeof item !== "object" || ancestors.has(item)) throw new Error();
    ancestors.add(item);
    if (Object.getOwnPropertySymbols(item).length) throw new Error();
    let result;
    if (Array.isArray(item)) {
      if (Object.getOwnPropertyNames(item).length !== item.length + 1) throw new Error();
      const values = [];
      for (let index = 0; index < item.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(item, index);
        if (!descriptor || !Object.hasOwn(descriptor, "value")) throw new Error();
        values.push(encode(descriptor.value, depth + 1));
      }
      result = `[${values.join(",")}]`;
    } else {
      if (![Object.prototype, null].includes(Object.getPrototypeOf(item))) throw new Error();
      if (Object.getOwnPropertyNames(item).length !== Object.keys(item).length) throw new Error();
      result = `{${Object.keys(item).sort().map((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(item, key);
        if (!Object.hasOwn(descriptor, "value")) throw new Error();
        return `${JSON.stringify(key)}:${encode(descriptor.value, depth + 1)}`;
      }).join(",")}}`;
    }
    ancestors.delete(item);
    return result;
  }
  try {
    const json = encode(value, 0);
    if (Buffer.byteLength(json, "utf8") > 64 * 1024) throw new Error();
    return json;
  } catch {
    throw new AppError("The offline payload must be bounded JSON data.", 400, { code: "OFFLINE_INVALID_PAYLOAD" });
  }
}

export function hashOfflinePayload(payload) {
  return createHash("sha256").update(canonicalOfflinePayload(payload)).digest("hex");
}
