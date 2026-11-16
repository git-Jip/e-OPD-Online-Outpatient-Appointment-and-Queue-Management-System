import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { hospitalBackupConfigFile, readHospitalBackupConfig } from "../src/services/hospitalBackupConfig.js";
import { authorizeHospitalB2Setup, configureHospitalB2Keys, hospitalBackupKeyCapabilities } from "../src/services/hospitalBackupKeySetup.js";

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Run this command in your own interactive terminal. Credentials are entered privately.");
  const [configuredFile, ...extra] = process.argv.slice(2);
  if (extra.length) throw new Error("Usage: npm run backup:configure-b2 -- [backup.env]");
  const configFile = configuredFile || hospitalBackupConfigFile();
  const config = await readHospitalBackupConfig(configFile);
  let hidden = false;
  const output = new Writable({ write(chunk, _encoding, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  } });
  const input = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  const ask = async (prompt, secret = false) => {
    process.stdout.write(prompt);
    hidden = secret;
    try { return (await input.question("")).trim(); }
    finally { hidden = false; if (secret) process.stdout.write("\n"); }
  };
  try {
    console.log("One-time Backblaze backup key setup");
    console.log("Use a master application key to create two restricted keys. The master key is never saved.");
    const accessKeyId = await ask("Master Application Key ID: ");
    const secretAccessKey = await ask("Master Application Key (hidden): ", true);
    const session = await authorizeHospitalB2Setup(config.b2, { accessKeyId, secretAccessKey });
    console.log("Bucket: " + config.b2.bucket + " | Prefix: " + config.b2.prefix);
    for (const [role, capabilities] of Object.entries(hospitalBackupKeyCapabilities)) {
      console.log(role + ": " + capabilities.join(", "));
    }
    console.log("Only the backup writer and retention values in your existing backup.env will be replaced.");
    console.log("The backup encryption key and existing cloud application keys remain unchanged.");
    const confirm = await ask("Type CREATE BACKUP KEYS to continue: ");
    const result = await configureHospitalB2Keys({ session, config: config.b2, configFile, confirm });
    console.log("Restricted keys saved to the protected backup configuration. No key values were printed.");
    const lock = session.bucket.fileLockConfiguration;
    const settings = lock?.isClientAuthorizedToRead ? lock.value : null;
    if (settings?.isFileLockEnabled && settings.defaultRetention?.mode === "compliance" &&
        settings.defaultRetention.period?.duration === 7 && settings.defaultRetention.period?.unit === "days") {
      console.log("Bucket default protection: seven-day compliance Object Lock.");
    } else {
      console.log("Next: configure seven-day compliance default Object Lock for " + result.bucket + " in Backblaze.");
      console.log("Once bucket Object Lock is enabled it cannot be disabled. New files remain protected until their seven-day lock expires.");
    }
    console.log("Automatic scheduling has not been enabled by this command.");
  } finally { input.close(); }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
