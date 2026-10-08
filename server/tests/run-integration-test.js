import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const target = process.argv[2];

if (!target) {
  throw new Error("Provide an integration test file to run.");
}

// Production and development use Clerk exclusively. Integration tests retain
// the isolated legacy-password harness so they can create local fixtures
// without calling the external identity provider.
process.env.NODE_ENV = "test";
if (process.argv.includes("--mock-paymongo")) {
  process.env.PAYMONGO_SECRET_KEY = "sk_test_eopd_integration_fixture";
}

await import(pathToFileURL(resolve(process.cwd(), target)).href);
