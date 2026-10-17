import { rehearseLatestOffsiteSnapshot } from "../src/services/offsiteBackupRehearsal.js";

if (!process.env.OFFSITE_REHEARSAL_DATABASE_URL) {
  console.error("Set OFFSITE_REHEARSAL_DATABASE_URL to a local PostgreSQL maintenance database.");
  process.exitCode = 2;
} else {
  try {
    console.log(JSON.stringify(await rehearseLatestOffsiteSnapshot(
      process.env.OFFSITE_REHEARSAL_DATABASE_URL,
    )));
  } catch (error) {
    console.error("Offsite restore rehearsal failed.", { category: error.code || error.name });
    process.exitCode = 1;
  }
}
