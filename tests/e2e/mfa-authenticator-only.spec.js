import { expect, test } from "@playwright/test";
import { mkdir, unlink, writeFile } from "node:fs/promises";

const fixture = new URL("../../client/.tmp/mfa-authenticator-only.html", import.meta.url);

test.beforeAll(async () => {
  await mkdir(new URL("../../client/.tmp/", import.meta.url), { recursive: true });
  await writeFile(fixture, `<!doctype html><html><body><div id="root"></div>
    <script type="module">
      import React from "react";
      import { createRoot } from "react-dom/client";
      import { MemoryRouter, Route, Routes } from "react-router-dom";
      import { ApplicationMfaPage } from "/src/pages/auth/ApplicationMfaPage.jsx";
      createRoot(document.getElementById("root")).render(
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
      );
    </script></body></html>`, { flag: "wx" });
});

test.afterAll(async () => { await unlink(fixture); });

async function openMfa(page, status) {
  // Isolate the real MFA page from external identity services and real accounts.
  await page.route("**/src/contexts/AuthContext.jsx*", (route) => route.fulfill({
    contentType: "application/javascript",
    body: `export function useAuth() { return {
      supabaseSignedIn: true, loading: false, logout: async () => {},
      completeSupabaseSession: async () => ({user: {role: "ADMIN", mfa: {accessBlocked: false}}})
    }; }`,
  }));
  await page.route("**/api/auth/mfa/status", (route) => route.fulfill({
    json: { required: true, ...status },
    headers: { "access-control-allow-origin": "*" },
  }));
  await page.goto("/.tmp/mfa-authenticator-only.html");
  await expect(page.getByRole("heading", { name: "Authenticator security" })).toBeVisible();
}

test("authenticator enrollment goes directly to the workspace after confirmation", async ({ page }) => {
  const requests = [];
  await page.route("**/api/auth/mfa/enroll", (route) => route.fulfill({
    json: { secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", uri: "otpauth://totp/e-OPD:test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=e-OPD" },
    headers: { "access-control-allow-origin": "*" },
  }));
  await page.route("**/api/auth/mfa/confirm", (route) => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ json: { verified: true }, headers: { "access-control-allow-origin": "*" } });
  });
  await openMfa(page, { enrolled: false, sessionVerified: false });
  await page.getByRole("button", { name: "Show setup code" }).click();
  await page.getByLabel("Six-digit authenticator code").fill("123456");
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Hospital workspace" })).toBeVisible();
  expect(requests).toEqual([{ code: "123456" }]);
  await expect(page.getByText("Save your recovery codes now")).toHaveCount(0);
});

test("returning users verify only with an authenticator code", async ({ page }) => {
  await page.route("**/api/auth/mfa/verify", (route) => route.fulfill({
    json: { verified: true }, headers: { "access-control-allow-origin": "*" },
  }));
  await openMfa(page, { enrolled: true, sessionVerified: false });
  await expect(page.getByRole("button", { name: "Use a recovery code" })).toHaveCount(0);
  await page.getByLabel("Six-digit authenticator code").fill("123456");
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Hospital workspace" })).toBeVisible();
});

test("an already verified session can continue without saving recovery codes", async ({ page }) => {
  await openMfa(page, { enrolled: true, sessionVerified: true });
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Hospital workspace" })).toBeVisible();
});
