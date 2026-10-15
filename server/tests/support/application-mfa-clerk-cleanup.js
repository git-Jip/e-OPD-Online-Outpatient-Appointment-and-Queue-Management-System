// Remove only development Clerk identities created by the local MFA browser
// proof if a prior test process was interrupted before its finally block.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import dotenv from "dotenv";
import { createClerkClient } from "@clerk/backend";

const sourceRoot = process.env.EOPD_MFA_SOURCE_REPO ??
  join(homedir(), "Desktop", "e-OPD");
const config = dotenv.parse(readFileSync(join(sourceRoot, "server", ".env")));
if (!config.CLERK_SECRET_KEY?.startsWith("sk_test_") ||
    !config.CLERK_PUBLISHABLE_KEY?.startsWith("pk_test_")) {
  throw new Error("Cleanup requires the Clerk development instance.");
}
const clerk = createClerkClient({
  secretKey: config.CLERK_SECRET_KEY,
  publishableKey: config.CLERK_PUBLISHABLE_KEY,
  telemetry: { disabled: true },
});
const candidates = [];
for (let offset = 0; ; offset += 100) {
  const page = await clerk.users.getUserList({ query: "mfa_proof_", limit: 100, offset });
  candidates.push(...page.data.filter((user) =>
    /^eopd-mfa-proof-[a-f0-9]{10}$/.test(user.externalId ?? "") &&
    user.emailAddresses.some((entry) =>
      /^mfa-proof\+clerk_test_[a-f0-9]{10}_[a-z_]+@example\.com$/.test(entry.emailAddress))));
  if (page.data.length < 100) break;
}
for (const user of candidates) await clerk.users.deleteUser(user.id);
console.log(`temporary_clerk_users_removed=${candidates.length}`);
