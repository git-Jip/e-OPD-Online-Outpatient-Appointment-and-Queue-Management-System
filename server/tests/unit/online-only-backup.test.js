import assert from "node:assert/strict";
import test from "node:test";
import { assertOnlineOnlyBackupArchive, retainedOperationalTables } from "../../src/security/onlineOnlyBackup.js";

function listing() {
  return [
    "10; 1255 100 FUNCTION public OperationalOfflineArchive_reject() owner",
    ...retainedOperationalTables.flatMap((table, index) => [
      `${100 + index}; 1259 ${200 + index} TABLE public ${table} owner`,
      `${300 + index}; 2620 ${400 + index} TRIGGER public ${table} OperationalOfflineArchive_readonly owner`,
    ]),
  ].join("\n");
}

test("restore accepts the complete retained archive set with table-specific seals", () => {
  assert.doesNotThrow(() => assertOnlineOnlyBackupArchive(listing()));
});

test("restore rejects old, partial, unsealed and unexpected archive schemas before execution", () => {
  for (const contents of [
    "10; 1259 100 TABLE public User owner",
    listing().replace(/^10;.*\n/, ""),
    listing().replace(/^300;.*\n/m, ""),
    listing().replace(/^100;.*\n/m, ""),
    listing() + "\n999; 1259 999 TABLE public LanUnknown owner",
    listing().replace("TRIGGER public OfflineDevice OperationalOfflineArchive_readonly", "TRIGGER public User OperationalOfflineArchive_readonly"),
  ]) {
    assert.throws(() => assertOnlineOnlyBackupArchive(contents), error =>
      error.statusCode === 409 && /original backup has not been changed/.test(error.message));
  }
});
