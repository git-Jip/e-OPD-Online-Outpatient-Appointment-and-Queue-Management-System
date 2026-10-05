import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

function hasRealClerkPublishableKey() {
  try {
    const clientEnv = readFileSync("client/.env", "utf8");
    const match = clientEnv.match(
      /^VITE_CLERK_PUBLISHABLE_KEY=["']?([^"'\r\n]+)/m,
    );
    return /^pk_(test|live)_/.test(match?.[1] ?? "");
  } catch {
    return false;
  }
}

async function expectNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => {
    const root = globalThis.document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);
}

async function expectClerkOrConfigurationMessage(page, mode) {
  if (!hasRealClerkPublishableKey()) {
    await expect(
      page.getByText(
        mode === "sign-in"
          ? "Sign-in is not configured"
          : "Registration is not configured",
      ),
    ).toBeVisible();
    return;
  }

  if (mode === "sign-in") {
    await expect(
      page.getByRole("heading", { name: "Sign in to e-OPD" }),
    ).toBeVisible();
    await expect(page.getByLabel("Username or email address")).toBeVisible();
    await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Show password" }),
    ).toBeVisible();
    return;
  }

  await expect(page.locator(".cl-rootBox").first()).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.locator("body")).toContainText(
    mode === "sign-in" ? /sign in/i : /create.*account|sign up/i,
  );
}

test("Clerk owns both sign-in and patient registration", async ({ page }) => {
  await page.goto("/login");
  await expectClerkOrConfigurationMessage(page, "sign-in");
  if (hasRealClerkPublishableKey()) {
    await expect(
      page.getByRole("textbox", { name: /username or email address/i }),
    ).toBeVisible();
    const passwordInput = page.getByLabel("Password", { exact: true });
    await expect(passwordInput).toBeVisible();
    await expect(passwordInput).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(passwordInput).toHaveAttribute("type", "text");
    await expect(page.getByRole("button", { name: "Hide password" })).toBeVisible();
    await page.getByRole("button", { name: "Hide password" }).click();
    await expect(passwordInput).toHaveAttribute("type", "password");
    await expect(
      page.getByRole("button", {
        name: "Sign in with email verification code",
      }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Sign in with email verification code" })
      .click();
    await expect(
      page.getByText("Enter your username or email before requesting a code."),
    ).toBeVisible();
  }
  await expect
    .poll(() =>
      page.evaluate(() =>
        globalThis.sessionStorage.getItem("eopd_clerk_auth_mode"),
      ),
    )
    .toBe("sign-in");

  await page.goto("/signup");
  await expectClerkOrConfigurationMessage(page, "sign-up");
  await expect
    .poll(() =>
      page.evaluate(() =>
        globalThis.sessionStorage.getItem("eopd_clerk_auth_mode"),
      ),
    )
    .toBe("sign-up");

  if (hasRealClerkPublishableKey()) {
    await expect(
      page.getByRole("textbox", { name: /username/i }),
    ).toBeVisible();
    await expect(page.getByLabel(/^password/i)).toBeVisible();
    const legalConsent = page.getByRole("checkbox", {
      name: /I (?:agree to|accept).*(?:Terms).*(?:Privacy)/i,
    });
    await expect(legalConsent).toBeVisible();
    await expect(legalConsent).not.toBeChecked();
  }

  await expect(page.getByText("Temporary password")).toHaveCount(0);
});

test("authentication pages fit a mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto("/login");
  await expectClerkOrConfigurationMessage(page, "sign-in");
  await expectNoHorizontalOverflow(page);

  await page.goto("/signup");
  await expectClerkOrConfigurationMessage(page, "sign-up");
  await expectNoHorizontalOverflow(page);
});

test("authentication pages open public legal documents", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("link", { name: "Terms and Conditions" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Privacy Notice" })).toBeVisible();

  await page.getByRole("link", { name: "Privacy Notice" }).click();
  await expect(page).toHaveURL(/\/login$/);

  const privacyDialog = page.getByRole("dialog", { name: "Privacy Notice" });
  await expect(privacyDialog).toBeVisible();
  await expect(
    privacyDialog.getByRole("heading", { name: /Your data privacy rights/ }),
  ).toBeVisible();
  await privacyDialog.getByRole("button", { name: "Close Privacy Notice" }).click();
  await expect(privacyDialog).toBeHidden();

  await page.goto("/terms");
  await expect(page.getByRole("heading", { name: "Terms and Conditions", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Medical care and emergencies/ })).toBeVisible();
});

test("legal documents fit a mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  for (const path of ["/terms", "/privacy"]) {
    await page.goto(path);
    await expectNoHorizontalOverflow(page);
  }
});

test("landing navigation opens the Clerk auth routes", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Sign In", exact: true }).click();
  await expect(page).toHaveURL(/\/login(?:\/.*)?$/);
  await expectClerkOrConfigurationMessage(page, "sign-in");

  await page.goto("/");
  await page.getByRole("link", { name: "Get Started" }).click();
  await expect(page).toHaveURL(/\/signup(?:\/.*)?$/);
  await expectClerkOrConfigurationMessage(page, "sign-up");
});

test("protected and account-security routes redirect signed-out users", async ({
  page,
}) => {
  for (const path of [
    "/admin/users",
    "/patient/payments",
    "/account/security/security",
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login(?:\/.*)?$/);
    await expectClerkOrConfigurationMessage(page, "sign-in");
  }
});

test("retired local password routes return to Clerk sign-in", async ({ page }) => {
  for (const path of ["/forgot-password", "/reset-password?token=retired"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login(?:\/.*)?$/);
  }
});

test("the retired application JWT is removed from browser storage", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => {
    globalThis.localStorage.setItem("eopd_access_token", "retired-token");
  });
  await page.reload();

  await expect
    .poll(() =>
      page.evaluate(() =>
        globalThis.localStorage.getItem("eopd_access_token"),
      ),
    )
    .toBeNull();
});
