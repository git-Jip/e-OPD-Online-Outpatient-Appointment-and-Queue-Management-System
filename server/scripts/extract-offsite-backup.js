import { extractLatestOffsiteSnapshot } from "../src/services/offsiteBackupService.js";

if (!process.argv[2]) {
  console.error("Usage: node scripts/extract-offsite-backup.js <new-output-directory>");
  process.exitCode = 2;
} else {
  try {
    const result = await extractLatestOffsiteSnapshot(process.argv[2]);
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error("Offsite backup extraction failed.", { category: error.code || error.name });
    process.exitCode = 1;
  }
}
