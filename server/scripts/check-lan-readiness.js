import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { assessPilotReadiness } from "../src/lan/qualification/readiness.js";
import { sourceVersion } from "../src/lan/qualification/version.js";
import { readVerificationKeys } from "../src/lan/security/keyFiles.js";

async function readJson(path) { const bytes = await readFile(path); if (bytes.length > 1048576) throw new Error("Oversized evidence."); return JSON.parse(bytes); }
try {
  const reports = [];
  for (const suite of ["lan", "regression", "browser"]) try { reports.push(await readJson(resolve(`../output/lan-phase10/${suite}.json`))); } catch { /* Missing proof stays unqualified. */ }
  const trustedKeys = process.env.LAN_QUALIFICATION_REVIEW_KEYS_PATH ? await readVerificationKeys(process.env.LAN_QUALIFICATION_REVIEW_KEYS_PATH) : new Map();
  const attestation = process.env.LAN_QUALIFICATION_ATTESTATION_PATH ? await readJson(process.env.LAN_QUALIFICATION_ATTESTATION_PATH) : null;
  const result = assessPilotReadiness({ reports, attestation, trustedKeys, fingerprint: (await sourceVersion()).fingerprint,
    expectedMachineReference: process.env.LAN_QUALIFICATION_MACHINE_REFERENCE, expectedConfigurationHash: process.env.LAN_QUALIFICATION_CONFIGURATION_HASH });
  process.stdout.write(`${JSON.stringify(result)}\n`); if (!result.readyForPilotApproval) process.exitCode = 1;
} catch { process.stderr.write("LAN_READINESS_UNVERIFIED: qualification evidence could not be verified.\n"); process.exitCode = 1; }
