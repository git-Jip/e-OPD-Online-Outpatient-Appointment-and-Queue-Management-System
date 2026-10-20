import { offlineCapturePayloadSchemas } from "./offlineCaptureSchemas.js";
import { offlineDigest } from "../../security/offlineGrantCrypto.js";

export function checkedOfflineBill(payload) {
  const value = offlineCapturePayloadSchemas["bill.draft"].parse(payload);
  return { ...value, snapshotHash: offlineDigest(value.snapshot) };
}

export function checkedOfflineCash(payload) {
  const value = offlineCapturePayloadSchemas["cash.capture"].parse(payload);
  return { ...value, snapshotHash: offlineDigest(value.snapshot) };
}

export function exactPaymentCentavos(value) {
  const text = value?.toFixed?.(2) ?? String(value);
  if (!/^(?:0|[1-9]\d{0,6})\.\d{2}$/.test(text)) throw new RangeError("The canonical payment amount is outside the offline range.");
  const centavos = Number(text.replace(".", ""));
  if (centavos > 100_000_000) throw new RangeError("The canonical payment amount is outside the offline range.");
  return centavos;
}

export function paymentAmount(centavos) {
  if (!Number.isInteger(centavos) || centavos < 0 || centavos > 100_000_000) {
    throw new RangeError("The captured amount is outside the offline range.");
  }
  return `${Math.floor(centavos / 100)}.${String(centavos % 100).padStart(2, "0")}`;
}
