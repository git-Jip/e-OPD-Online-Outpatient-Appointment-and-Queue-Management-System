import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

function hasRealClerkPublishableKey() {
  try {
    const clientEnv = readFileSync("client/.env", "utf8");
    const match = clientEnv.match(/^VITE_CLERK_PUBLISHABLE_KEY=["']?([^"'\r\n]+)/m);
    return /^pk_(test|live)_/.test(match?.[1] ?? "");
  } catch {
    return false;
  }
}

async function fillPatientInformation(page) {
  await page.getByLabel("First name").fill("Smoke");
  await page.getByLabel("Last name").fill("Patient");
  await page.getByLabel("Contact number").fill("09171234567");
  await page.getByLabel("Date of birth").fill("1995-01-04");
  await page.getByLabel("Address").fill("Temporary e2e address");
}

async function expectNoHorizontalOverflow(page) {
  const overflow = await page.evaluate(() => {
    const root = globalThis.document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);
}

test("login and patient registration pages render", async ({ page }) => {
  await page.goto("/login");
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue with Google" }),
  ).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();

  await page.goto("/signup");
  await expect(
    page.getByRole("heading", { name: "Patient registration" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Create account with Google" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Register with email" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Register with email" }).click();
  await expect(page).toHaveURL(/\/signup\/patient$/);
  await expect(
    page.getByRole("heading", { name: "Have you visited this hospital before?" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Back" })).toHaveCount(0);
  await page.getByRole("button", { name: "New patient" }).click();
  await expect(
    page.getByRole("heading", { name: "Patient information" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Account access" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Continue" }),
  ).toBeVisible();

  await fillPatientInformation(page);
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(
    page.getByRole("heading", { name: "Account access", level: 2 }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Back" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Change" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Create patient account" })).toBeVisible();
});

test("auth pages fit mobile width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto("/login");
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.goto("/signup");
  await expect(
    page.getByRole("button", { name: "Create account with Google" }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole("link", { name: "Register with email" }).click();
  await page.getByRole("button", { name: "Old patient" }).click();
  await expect(page.getByLabel("Previous doctor")).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("Google auth buttons are ready or explain Clerk setup", async ({
  page,
}) => {
  await page.goto("/login");
  const loginGoogleButton = page.getByRole("button", {
    name: /Continue with Google|Opening Google/,
  });

  await expect(loginGoogleButton).toBeVisible();

  if (!hasRealClerkPublishableKey()) {
    await loginGoogleButton.click();
    await expect(
      page.getByText(
        "Clerk is not configured yet. Add your Clerk keys, then this Google sign-in button will open Clerk.",
      ),
    ).toBeVisible();
  }

  await page.goto("/signup");
  const signupGoogleButton = page.getByRole("button", {
    name: /Create account with Google|Opening Google/,
  });

  await expect(
    signupGoogleButton,
  ).toBeVisible();

  if (!hasRealClerkPublishableKey()) {
    await signupGoogleButton.click();
    await expect(
      page.getByText(
        "Clerk is not configured yet. Add your Clerk keys, then this Google account creation button will open Clerk.",
      ),
    ).toBeVisible();
  }
});

test("landing navigation opens login and registration cleanly", async ({
  page,
}) => {
  await page.goto("/");

  await page.getByRole("link", { name: "Sign In", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await expect(page.getByText("Your account is not active yet.")).toHaveCount(0);

  await page.goto("/");

  await page.getByRole("link", { name: "Get Started" }).click();
  await expect(page).toHaveURL(/\/signup$/);
  await expect(
    page.getByRole("heading", { name: "Patient registration" }),
  ).toBeVisible();
  await expect(page.getByText("Your account is not active yet.")).toHaveCount(0);
});

test("cancelled Google sign-in returns to login", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    globalThis.sessionStorage.setItem(
      "eopd_pending_google_sync_v2",
      String(Date.now()),
    );
    globalThis.sessionStorage.setItem("eopd_google_return_path", "/login");
  });

  await page.goto("/sso-callback?error=access_denied");
  await expect(page).toHaveURL(/\/login$/, { timeout: 20_000 });
  await expect(
    page.getByText(
      "Google sign-in was cancelled. You can try again or continue with email.",
    ),
  ).toBeVisible();
});

test("cancelled Google signup returns with Google button enabled", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => {
    globalThis.sessionStorage.setItem(
      "eopd_pending_google_sync_v2",
      String(Date.now()),
    );
    globalThis.sessionStorage.setItem("eopd_google_return_path", "/signup");
  });

  await page.goto("/sso-callback?error=access_denied");
  await expect(page).toHaveURL(/\/signup$/, { timeout: 20_000 });
  await expect(
    page.getByText(
      "Google sign-in was cancelled. You can try again or continue with email.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: /Create account with Google|Opening Google/,
    }),
  ).toBeEnabled();
});

test("Google callback does not return to login before Clerk can finish", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => {
    globalThis.sessionStorage.setItem(
      "eopd_pending_google_sync_v2",
      String(Date.now()),
    );
    globalThis.sessionStorage.setItem("eopd_google_return_path", "/login");
  });

  await page.goto("/sso-callback");
  await page.waitForTimeout(2500);
  await expect(page).toHaveURL(/\/sso-callback$/);
});

test("protected administrator pages redirect signed-out users", async ({
  page,
}) => {
  await page.goto("/admin/users");
  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
});

test("login form shows validation messages before submitting", async ({
  page,
}) => {
  await page.goto("/login");

  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Email address is required.")).toBeVisible();
  await expect(page.getByText("Password is required.")).toBeVisible();

  await page.getByLabel("Email address").fill("not-an-email");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
});

test("email login opens the correct dashboard", async ({ page, request }) => {
  const stamp = Date.now();
  const email = `e2e-login-${stamp}@eopd.test`;
  const password = "LoginCheck123";

  await request.post("http://127.0.0.1:4000/api/auth/signup", {
    data: {
      firstName: `SmokePatient${stamp}`,
      lastName: `Patient${stamp}`,
      contactNumber: `09${Math.floor(100000000 + Math.random() * 899999999)}`,
      addressLine: "Temporary e2e address",
      dateOfBirth: "1995-01-04",
      email,
      password,
      termsAccepted: true,
    },
  });

  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(/\/patient\/dashboard$/);
  await expect(page.getByRole("button", { name: "Mailbox" })).toBeVisible();
  await page.getByRole("button", { name: "Mailbox" }).click();
  await expect(
    page.getByText("No documents ready for download."),
  ).toBeVisible();
});

test("forgot password recovery flow is guided and functional", async ({
  page,
}) => {
  await page.route("**/auth/forgot-password", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        message:
          "If an account exists for that email, password reset instructions have been created.",
        resetToken: "a".repeat(64),
      }),
    });
  });

  await page.goto("/forgot-password");
  await expect(
    page.getByRole("heading", { name: "Find your account" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Email address is required.")).toBeVisible();

  await page.getByLabel("Email address").fill("patient@example.com");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(
    page.getByText("Recovery request created"),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Continue to reset password" }),
  ).toHaveAttribute("href", `/reset-password?token=${"a".repeat(64)}`);
});

test("reset password validates and submits new credentials", async ({
  page,
}) => {
  await page.route("**/auth/reset-password", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ message: "Password updated successfully." }),
    });
  });

  await page.goto(`/reset-password?token=${"b".repeat(64)}`);
  await expect(
    page.getByRole("heading", { name: "Create a new password" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Update password" }).click();
  await expect(
    page.getByText("Password must contain at least 8 characters."),
  ).toBeVisible();
  await expect(page.getByText("Confirm your new password.")).toBeVisible();

  await page.getByLabel("New password").fill("StrongPass123");
  await page.getByLabel("Confirm password").fill("Different123");
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByText("Passwords do not match.")).toBeVisible();

  await page.getByLabel("Confirm password").fill("StrongPass123");
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByText("Password updated successfully.")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Return to sign in" }),
  ).toBeVisible();
});

test("password visibility toggles on auth forms", async ({ page }) => {
  await page.goto("/login");
  const loginPassword = page.getByLabel("Password", { exact: true });

  await expect(loginPassword).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(loginPassword).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(loginPassword).toHaveAttribute("type", "password");

  await page.goto("/signup/patient");
  await page.getByRole("button", { name: "New patient" }).click();
  await fillPatientInformation(page);
  await page.getByRole("button", { name: "Continue" }).click();
  const signupPassword = page.getByLabel("Password", { exact: true });

  await expect(
    page.getByRole("heading", { name: "Account access", level: 2 }),
  ).toBeVisible();
  await expect(signupPassword).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(signupPassword).toHaveAttribute("type", "text");
});

test("signup form shows validation messages before submitting", async ({
  page,
}) => {
  await page.goto("/signup/patient");
  await page.getByRole("button", { name: "New patient" }).click();

  await page.getByRole("button", { name: "Continue" }).click();

  await expect(
    page.getByText("First name must contain at least 2 characters."),
  ).toBeVisible();
  await expect(
    page.getByText("Last name must contain at least 2 characters."),
  ).toBeVisible();
  await expect(
    page.getByText("Enter a valid 10 to 15 digit contact number."),
  ).toBeVisible();
  await expect(page.getByText("Date of birth is required.")).toBeVisible();
  await expect(
    page.getByText("Address must contain at least 5 characters."),
  ).toBeVisible();
  await expect(page.getByText("Enter a valid email address.")).toHaveCount(0);
  await expect(
    page.getByText("Password must contain at least 8 characters."),
  ).toHaveCount(0);

  await fillPatientInformation(page);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Create patient account" }).click();

  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await expect(
    page.getByText("Password must contain at least 8 characters."),
  ).toBeVisible();
  await expect(
    page.getByText("You must accept the terms and conditions."),
  ).toBeVisible();
});

test("old patient registration can include the previous doctor", async ({
  page,
}) => {
  await page.goto("/signup/patient");
  await page.getByRole("button", { name: "Old patient" }).click();

  await expect(page.getByLabel("Last visit date")).toBeVisible();

  const previousDoctor = page.getByLabel("Previous doctor");

  await previousDoctor.fill("Dr. Maria Santos");

  await expect(previousDoctor).toHaveValue("Dr. Maria Santos");
});
