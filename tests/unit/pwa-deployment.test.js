import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const vercel = JSON.parse(await readFile(new URL("../../client/vercel.json", import.meta.url), "utf8"));
const render = await readFile(new URL("../../render.yaml", import.meta.url), "utf8");
const renderServices = render.split(/(?=^ {2}- type: web\r?$)/m);
const renderWeb = renderServices.find((service) => /name: e-opd-production-web\r?$/m.test(service));
const renderApi = renderServices.find((service) => /name: e-opd-production-api\r?$/m.test(service));

// A navigation keeps its original URL when the host rewrites it to index.html.
const shellRequests = [
  "/", "/index.html", "/sw.js", "/manifest.webmanifest",
  "/login", "/auth/complete", "/patient/appointments",
  "/payment-return", "/secretary/queue-display",
];

function assertRevalidation(value) {
  const directives = value.toLowerCase().split(",").map((directive) => directive.trim());
  for (const directive of ["no-cache", "max-age=0", "must-revalidate"]) {
    assert.ok(directives.includes(directive), `Missing ${directive}: ${value}`);
  }
  assert.doesNotMatch(value, /immutable|s-maxage|stale-while-revalidate|stale-if-error/i);
}

test("Vercel revalidates the worker, manifest and every SPA navigation", () => {
  for (const path of shellRequests) {
    const matches = (vercel.headers ?? []).filter((rule) => new RegExp(`^${rule.source}$`).test(path));
    const cacheHeaders = matches.flatMap((rule) => rule.headers)
      .filter((header) => header.key.toLowerCase() === "cache-control");
    assert.equal(cacheHeaders.length, 1, `Expected one unambiguous cache policy for ${path}`);
    assertRevalidation(cacheHeaders[0].value);
  }
});

test("Render's static host revalidates shell requests without changing the API host", () => {
  assert.ok(renderWeb, "Missing production static host");
  assert.ok(renderApi, "Missing production API host");
  const headerBlock = renderWeb.match(/^ {4}headers:\r?\n((?:^ {6}.*(?:\r?\n|$))+)/m)?.[1] ?? "";
  const headers = [...headerBlock.matchAll(/- path: ([^\r\n]+)\r?\n {8}name: ([^\r\n]+)\r?\n {8}value: ([^\r\n]+)/g)];
  const cacheHeaders = headers.filter(([, , name]) => name.toLowerCase() === "cache-control");
  assert.equal(cacheHeaders.length, 1, "Expected one unambiguous static-host cache policy");
  const [, path, , value] = cacheHeaders[0];
  assert.equal(path, "/*", "All original SPA URLs must revalidate before the index rewrite");
  assertRevalidation(value);
  assert.doesNotMatch(renderApi, /^ {4}headers:/m);
});

test("PWA headers preserve deployment build guards and SPA rewrites", () => {
  assert.equal(vercel.buildCommand, "EOPD_RELEASE_TARGET=production npm run build");
  assert.deepEqual(vercel.rewrites, [{ source: "/(.*)", destination: "/index.html" }]);
  assert.match(renderWeb, /^ {4}buildCommand: npm ci --include=dev && npm run build:render\r?$/m);
  assert.match(renderWeb, /^ {4}staticPublishPath: dist\r?$/m);
  assert.match(renderWeb, /^ {4}routes:\r?\n {6}- type: rewrite\r?\n {8}source: \/\*\r?\n {8}destination: \/index.html\r?$/m);
  assert.match(renderWeb, /- key: EOPD_STATIC_RELEASE\r?\n {8}value: disabled/);
});
