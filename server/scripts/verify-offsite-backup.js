import { verifyLatestOffsiteSnapshot } from "../src/services/offsiteBackupService.js";

try {
  const result = await verifyLatestOffsiteSnapshot();
  console.log(JSON.stringify(result));
} catch (error) {
  console.error("Offsite backup verification failed.", { category: error.code || error.name });
  process.exitCode = 1;
}
