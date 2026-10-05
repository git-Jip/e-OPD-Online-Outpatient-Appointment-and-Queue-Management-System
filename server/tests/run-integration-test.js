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

await import(pathToFileURL(resolve(process.cwd(), target)).href);
