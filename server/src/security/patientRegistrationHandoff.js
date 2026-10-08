import { createHmac, timingSafeEqual } from "node:crypto";
import { AppError } from "../common/utils/AppError.js";
import { pairingSecretKey } from "./patientAccountPairingCode.js";

const DOMAIN = "eopd:walk-in-registration-handoff:v1\0";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

function unavailable() {
  return new AppError("This registration handoff is unavailable. Ask OPD staff for help.", 409);
}

function signature(payload, key) {
  return createHmac("sha256", key).update(DOMAIN).update(payload).digest();
}

export function createRegistrationHandoff({ appointmentId, patientId, staffUserId, createdAt }, secretHex) {
  const key = pairingSecretKey(secretHex);
  const payload = Buffer.from(JSON.stringify([
    "r1", appointmentId, patientId, staffUserId, createdAt.toISOString(),
  ])).toString("base64url");
  return {
    proof: payload + "." + signature(payload, key).toString("base64url"),
    expiresAt: new Date(createdAt.getTime() + FIFTEEN_MINUTES_MS),
  };
}

export function verifyRegistrationHandoff(proof, secretHex) {
  const key = pairingSecretKey(secretHex);
  if (typeof proof !== "string" || proof.length > 512) throw unavailable();
  const parts = proof.split(".");
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]{1,400}$/.test(parts[0]) ||
      !/^[A-Za-z0-9_-]{43}$/.test(parts[1])) throw unavailable();
  const received = Buffer.from(parts[1], "base64url");
  const expected = signature(parts[0], key);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    throw unavailable();
  }
  let fields;
  try {
    fields = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  } catch {
    throw unavailable();
  }
  if (!Array.isArray(fields) || fields.length !== 5 || fields[0] !== "r1" ||
      !fields.slice(1, 4).every((value) => typeof value === "string" && UUID.test(value)) ||
      typeof fields[4] !== "string") throw unavailable();
  const createdAt = new Date(fields[4]);
  if (Number.isNaN(createdAt.getTime()) || createdAt.toISOString() !== fields[4]) throw unavailable();
  return {
    appointmentId: fields[1],
    patientId: fields[2],
    staffUserId: fields[3],
    createdAt,
  };
}

export function automaticHandoffDeadline(createdAt) {
  return new Date(createdAt.getTime() + FIFTEEN_MINUTES_MS);
}
