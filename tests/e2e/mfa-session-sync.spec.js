import { expect, test } from "@playwright/test";
import { mkdir, unlink, writeFile } from "node:fs/promises";

const fixture = new URL("../../client/.tmp/mfa-session-sync.html", import.meta.url);
const authorization = "Bearer isolated-unchanged-session-token";

test.beforeAll(async () => {
  await mkdir(new URL("../../client/.tmp/", import.meta.url), { recursive: true });
  await writeFile(fixture, `<!doctype html><html><body><div id="root"></div>
    <script type="module">
      import React from "react";
      import { createRoot } from "react-dom/client";
      import { MemoryRouter, Route, Routes } from "react-router-dom";
      import { AuthProvider, useAuth } from "/src/contexts/AuthContext.jsx";
      import { ApplicationMfaPage } from "/src/pages/auth/ApplicationMfaPage.jsx";
      function SessionProbe() {
        const auth = useAuth();
        globalThis.fixtureAuth = auth;
        return React.createElement("output", {"data-testid": "session-state"},
          auth.loading ? "loading" : auth.user?.mfa?.accessBlocked ? "blocked" : "ready");
      }
      createRoot(document.getElementById("root")).render(
        React.createElement(AuthProvider, null,
          React.createElement(SessionProbe),
          React.createElement(MemoryRouter, { initialEntries: ["/account/mfa-enrollment"] },
            React.createElement(Routes, null,
              React.createElement(Route, {
                path: "/account/mfa-enrollment", element: React.createElement(ApplicationMfaPage)
              }),
              React.createElement(Route, {
                path: "/admin/dashboard", element: React.createElement("h1", null, "Hospital workspace")
              })
            )
          )
        )
      );
    </script></body></html>`, { flag: "wx" });
});

test.afterAll(async () => { await unlink(fixture); });

async function isolateIdentity(page) {
  // Exercise the real provider and HTTP services without contacting Google,
  // Supabase, or any real account. The access token deliberately never changes.
  await page.route("**/src/config/supabase.js*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: `export const isSupabaseConfigured = true;
      export const supabase = {auth: {
        getSession: async () => ({data: {session: {access_token: "isolated-unchanged-session-token"}}}),
        onAuthStateChange: () => ({data: {subscription: {unsubscribe() {}}}}),
        signOut: async () => ({error: null})
      }};`,
  }));
}

test("authenticator verification refreshes the same session before opening the admin workspace", async ({ page }) => {
  await isolateIdentity(page);
  let verified = false;
  const syncRequests = [];
  const verificationRequests = [];
  await page.route("**/api/auth/supabase/sync", (route) => {
    syncRequests.push({
      authorization: route.request().headers().authorization,
      body: route.request().postDataJSON(),
      verified,
    });
    return route.fulfill({ json: { user: { role: "ADMIN", mfa: { accessBlocked: !verified } } } });
  });
  await page.route("**/api/auth/mfa/status", (route) => route.fulfill({
    json: { required: true, enrolled: true, sessionVerified: verified },
  }));
  await page.route("**/api/auth/mfa/verify", (route) => {
    verificationRequests.push(route.request().postDataJSON());
    verified = true;
    return route.fulfill({ json: { verified: true } });
  });

  await page.goto("/.tmp/mfa-session-sync.html");
  await expect(page.getByTestId("session-state")).toHaveText("blocked");
  await page.getByLabel("Six-digit authenticator code").fill("123456");
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Hospital workspace" })).toBeVisible();
  await expect(page.getByTestId("session-state")).toHaveText("ready");
  await expect(page.getByText("Authenticator verification is still required for this session.")).toHaveCount(0);
  expect(verificationRequests).toEqual([{ code: "123456" }]);
  expect(syncRequests).toEqual([
    { authorization, body: { mode: "sign-in", termsAccepted: false }, verified: false },
    { authorization, body: { mode: "sign-in", termsAccepted: false }, verified: true },
  ]);
});

test("overlapping session syncs coalesce while later calls fetch current permissions", async ({ page }) => {
  await isolateIdentity(page);
  let syncCount = 0;
  let releaseSync;
  await page.route("**/api/auth/supabase/sync", async (route) => {
    syncCount += 1;
    if (syncCount === 2) await new Promise((resolve) => { releaseSync = resolve; });
    await route.fulfill({ json: { user: { role: "ADMIN", mfa: { accessBlocked: true } } } });
  });
  await page.route("**/api/auth/mfa/status", (route) => route.fulfill({
    json: { required: true, enrolled: true, sessionVerified: false },
  }));
  await page.goto("/.tmp/mfa-session-sync.html");
  await expect(page.getByTestId("session-state")).toHaveText("blocked");
  expect(syncCount).toBe(1);

  const overlapping = page.evaluate(() => Promise.all([
    globalThis.fixtureAuth.completeSupabaseSession("sign-in"),
    globalThis.fixtureAuth.completeSupabaseSession("sign-in"),
  ]));
  await expect.poll(() => syncCount).toBe(2);
  releaseSync();
  await overlapping;
  expect(syncCount).toBe(2);

  await page.evaluate(() => globalThis.fixtureAuth.completeSupabaseSession("sign-in"));
  expect(syncCount).toBe(3);
});

test("a fresh blocked response still prevents access after a code was accepted", async ({ page }) => {
  await isolateIdentity(page);
  let syncCount = 0;
  await page.route("**/api/auth/supabase/sync", (route) => {
    syncCount += 1;
    return route.fulfill({ json: { user: { role: "ADMIN", mfa: { accessBlocked: true } } } });
  });
  await page.route("**/api/auth/mfa/status", (route) => route.fulfill({
    json: { required: true, enrolled: true, sessionVerified: false },
  }));
  await page.route("**/api/auth/mfa/verify", (route) => route.fulfill({ json: { verified: true } }));
  await page.goto("/.tmp/mfa-session-sync.html");
  await page.getByLabel("Six-digit authenticator code").fill("123456");
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Authenticator verification is still required for this session.");
  await expect(page.getByTestId("session-state")).toHaveText("blocked");
  await expect(page.getByRole("heading", { name: "Hospital workspace" })).toHaveCount(0);
  expect(syncCount).toBe(2);
});

test("an older failed sync cannot discard a newer request in progress", async ({ page }) => {
  await isolateIdentity(page);
  let syncCount = 0;
  let releaseOldSync;
  let releaseNewSync;
  await page.route("**/api/auth/supabase/sync", async (route) => {
    const requestNumber = ++syncCount;
    if (requestNumber === 2) {
      await new Promise((resolve) => { releaseOldSync = resolve; });
      await route.fulfill({ status: 503, json: { message: "Isolated older request failure" } });
      return;
    }
    if (requestNumber === 3) await new Promise((resolve) => { releaseNewSync = resolve; });
    await route.fulfill({ json: { user: { role: "ADMIN", mfa: { accessBlocked: true } } } });
  });
  await page.route("**/api/auth/mfa/status", (route) => route.fulfill({
    json: { required: true, enrolled: true, sessionVerified: false },
  }));
  await page.goto("/.tmp/mfa-session-sync.html");
  await expect(page.getByTestId("session-state")).toHaveText("blocked");

  await page.evaluate(() => {
    globalThis.fixtureOldSync = globalThis.fixtureAuth.completeSupabaseSession("sign-in").catch(() => null);
  });
  await expect.poll(() => syncCount).toBe(2);
  await page.evaluate(() => {
    globalThis.fixtureNewSync = globalThis.fixtureAuth.completeSupabaseSession("sign-up");
  });
  await expect.poll(() => syncCount).toBe(3);
  releaseOldSync();
  await page.evaluate(() => globalThis.fixtureOldSync);

  await page.evaluate(() => {
    globalThis.fixtureDuplicateSync = globalThis.fixtureAuth.completeSupabaseSession("sign-up");
  });
  releaseNewSync();
  await page.evaluate(() => Promise.all([globalThis.fixtureNewSync, globalThis.fixtureDuplicateSync]));
  expect(syncCount).toBe(3);
  await expect(page.getByTestId("session-state")).toHaveText("blocked");
});

