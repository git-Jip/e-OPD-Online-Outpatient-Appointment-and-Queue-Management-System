import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

function hasRealClerkPublishableKey() {
  if (process.env.EOPD_TEST_CLERK_CONFIGURED === "false") return false;
  if (process.env.EOPD_TEST_CLERK_CONFIGURED === "true") return true;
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

async function fillPatientDetails(page) {
  await page.getByLabel("First name").fill("Demo");
  await page.getByLabel("Last name").fill("Signup");
  await page.getByLabel("Contact number").fill("09999999999");
  await page.getByLabel("Date of birth").fill("1990-01-01");
  await page.locator('input[name="addressLine"]').fill("Fictional Test Street");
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
  test.setTimeout(60_000);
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
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in with email verification code" })).toHaveCount(0);
    await page.getByRole("button", { name: "Forgot password?" }).click();
    await expect(
      page.getByText("Enter your username or email first, then choose Forgot password."),
    ).toBeVisible();
  }
  if (hasRealClerkPublishableKey()) {
    await expect
      .poll(() =>
        page.evaluate(() =>
          globalThis.sessionStorage.getItem("eopd_clerk_auth_mode"),
        ),
      )
      .toBe("sign-in");
  }

  await page.goto("/signup");
  if (!hasRealClerkPublishableKey()) {
    await expectClerkOrConfigurationMessage(page, "sign-up");
    return;
  }
  await expect(page.getByRole("heading", { name: "Have you visited this hospital before?" })).toBeVisible();
  await expect(page.locator(".cl-rootBox")).toHaveCount(0);
  await page.getByRole("button", { name: /New patient/ }).click();
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("eopd_patient_signup_choice")))
    .toBe("new");
  await expect(page.getByRole("heading", { name: "Patient information" })).toBeVisible();
  await expect(page.locator(".cl-rootBox")).toHaveCount(0);
  await page.getByRole("button", { name: "Continue to account setup" }).click();
  await expect(page.getByText("First name must contain at least 2 characters.")).toBeVisible();
  await fillPatientDetails(page);
  await page.getByRole("button", { name: "Continue to account setup" }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("eopd_patient_signup_draft"))?.details.firstName)).toBe("Demo");
  await expect(page).not.toHaveURL(/Demo|Signup|Fictional/);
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
  if (hasRealClerkPublishableKey()) {
    await page.getByRole("button", { name: /New patient/ }).click();
    await expect(page.getByRole("heading", { name: "Patient information" })).toBeVisible();
  } else {
    await expectClerkOrConfigurationMessage(page, "sign-up");
  }
  await expectNoHorizontalOverflow(page);
});

test("existing hospital patient can choose before account creation", async ({ page }) => {
  await page.goto("/signup");
  if (!hasRealClerkPublishableKey()) return;
  await page.getByRole("button", { name: /Existing hospital patient/ }).click();
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem("eopd_patient_signup_choice")))
    .toBe("old");
  await expect(page.getByRole("heading", { name: "Patient information" })).toBeVisible();
  await expect(page.getByLabel("Last visit date")).toBeVisible();
  await fillPatientDetails(page);
  await page.getByRole("button", { name: "Continue to account setup" }).click();
  await expectClerkOrConfigurationMessage(page, "sign-up");
  await expect(page.getByRole("heading", { name: "Have you visited this hospital before?" })).toHaveCount(0);
});

test("back navigation keeps entered Patient information", async ({ page }) => {
  await page.goto("/signup");
  if (!hasRealClerkPublishableKey()) return;
  await page.getByRole("button", { name: /New patient/ }).click();
  await fillPatientDetails(page);
  await expect(page.getByRole("button", { name: "Continue to account setup" }).locator("xpath=..")).toHaveClass(/sm:grid-cols-2/);
  await page.getByRole("button", { name: "Continue to account setup" }).click();
  await page.getByRole("button", { name: "Edit patient information" }).click();
  await expect(page.getByLabel("First name")).toHaveValue("Demo");
  await expect(page.locator('input[name="addressLine"]')).toHaveValue("Fictional Test Street");
  await page.getByRole("button", { name: "Back to patient type" }).click();
  await page.getByRole("button", { name: /Existing hospital patient/ }).click();
  await expect(page.getByLabel("First name")).toHaveValue("Demo");
});

test("new-patient draft omits hidden existing-patient visit details", async ({ page }) => {
  await page.goto("/signup");
  if (!hasRealClerkPublishableKey()) return;
  await page.getByRole("button", { name: /Existing hospital patient/ }).click();
  await fillPatientDetails(page);
  await page.getByLabel("Last visit date").fill("2020-01-01");
  await page.getByLabel("Previous doctor").fill("Dr Historical");
  await page.getByRole("button", { name: "Back to patient type" }).click();
  await page.getByRole("button", { name: /New patient/ }).click();
  await expect(page.getByLabel("First name")).toHaveValue("Demo");
  await page.getByRole("button", { name: "Continue to account setup" }).click();
  const draft = await page.evaluate(() => JSON.parse(sessionStorage.getItem("eopd_patient_signup_draft")));
  expect(draft.choice).toBe("new");
  expect(draft.details.lastHospitalVisitDate).toBe("");
  expect(draft.details.previousHospitalDoctor).toBe("");
});

test("signup profile collects an address without appointment priority or separate locality fields", async ({ page }) => {
  await page.goto("/signup");
  if (!hasRealClerkPublishableKey()) return;
  await page.getByRole("button", { name: /New patient/ }).click();
  await page.getByLabel("Date of birth").fill("1950-01-01");
  await expect(page.getByLabel("Address", { exact: true })).toBeVisible();
  for (const label of ["Priority lane", "City / Municipality", "Province", "Postal code"]) {
    await expect(page.getByLabel(label, { exact: true })).toHaveCount(0);
  }
});

test("public signup with a trailing slash still requires the patient choice", async ({ page }) => {
  await page.goto("/signup/");
  if (!hasRealClerkPublishableKey()) return;
  await expect(page.getByRole("heading", { name: "Have you visited this hospital before?" })).toBeVisible();
  await expect(page.locator(".cl-rootBox")).toHaveCount(0);
});

test("opening sign-in discards an unfinished patient choice", async ({ page }) => {
  await page.goto("/signup");
  if (!hasRealClerkPublishableKey()) return;
  await page.getByRole("button", { name: /Existing hospital patient/ }).click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("eopd_patient_signup_choice"))).toBe("old");
  await fillPatientDetails(page);
  await page.getByRole("button", { name: "Continue to account setup" }).click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("eopd_patient_signup_draft"))).not.toBeNull();

  await page.goto("/login");
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("eopd_patient_signup_choice"))).toBeNull();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("eopd_patient_signup_draft"))).toBeNull();
});

test("the short-lived patient draft only binds to an incomplete Patient", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const draft = await import("/src/utils/patientSignupDraft.js");
    const choice = await import("/src/utils/patientSignupChoice.js");
    const details = { firstName: "Demo", lastName: "OnlyThisTab" };
    draft.savePatientSignupDraft("new", details);
    const saved = draft.getPatientSignupDraft();
    const wrongRole = draft.bindPatientSignupDraft({ id: "staff", role: "OPD_STAFF" });
    draft.savePatientSignupDraft("new", details);
    const patient = draft.bindPatientSignupDraft({ id: "patient-a", role: "PATIENT", profileComplete: false });
    const owned = draft.getPatientSignupDraftForUser("patient-a")?.details.firstName;
    const other = draft.getPatientSignupDraftForUser("patient-b");
    choice.setPatientSignupChoice("new");
    sessionStorage.setItem("eopd_patient_signup_draft", JSON.stringify({ ...draft.getPatientSignupDraft(), createdAt: Date.now() - draft.patientSignupDraftLifetimeMs - 1 }));
    const expired = draft.getPatientSignupDraft();
    return { saved: saved.details.firstName, wrongRole, patient, owned, other, expired, expiredChoice: choice.getPatientSignupChoice(), local: localStorage.getItem("eopd_patient_signup_draft") };
  });
  expect(result).toEqual({ saved: "Demo", wrongRole: false, patient: true, owned: "Demo", other: null, expired: null, expiredChoice: "", local: null });
});

test("a rejected draft cannot pass its patient type to an existing account", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const draft = await import("/src/utils/patientSignupDraft.js");
    const choice = await import("/src/utils/patientSignupChoice.js");
    const { getSignupCompletionPath } = await import("/src/utils/auth.js");
    choice.setPatientSignupChoice("old");
    draft.savePatientSignupDraft("old", { firstName: "Demo" });
    const accepted = draft.reconcilePatientSignupDraft(
      { id: "existing-patient", role: "PATIENT", profileComplete: false },
      false,
    );
    return {
      accepted,
      choice: choice.getPatientSignupChoice(),
      draft: draft.getPatientSignupDraft(),
      existingPatientPath: getSignupCompletionPath({ role: "PATIENT", profileComplete: false }),
    };
  });
  expect(result).toEqual({
    accepted: false,
    choice: "",
    draft: null,
    existingPatientPath: "/patient/profile",
  });
});

test("a completed Clerk signup can recover details for review after a lost sync response", async ({ page }) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const draft = await import("/src/utils/patientSignupDraft.js");
    const patient = { id: "new-patient", role: "PATIENT", profileComplete: false };
    const signUp = {
      status: "complete",
      createdUserId: "clerk-new-patient",
      createdSessionId: "session-new-patient",
    };
    const matched = draft.isCurrentClerkSignup(signUp, "clerk-new-patient", "session-new-patient");
    const wrongSession = draft.isCurrentClerkSignup(signUp, "clerk-new-patient", "another-session");
    draft.savePatientSignupDraft("old", { firstName: "Demo" });
    const recovered = draft.reconcilePatientSignupDraft(patient, false, matched);
    return {
      matched,
      wrongSession,
      recovered,
      recoveryName: draft.getPatientSignupRecoveryDraftForUser(patient.id)?.details.firstName,
      autoSaveDraft: draft.getPatientSignupDraftForUser(patient.id),
    };
  });
  expect(result).toEqual({
    matched: true,
    wrongSession: false,
    recovered: true,
    recoveryName: "Demo",
    autoSaveDraft: null,
  });
});

test("the patient draft expires without another app read", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  await page.evaluate(async () => {
    const draft = await import("/src/utils/patientSignupDraft.js");
    const choice = await import("/src/utils/patientSignupChoice.js");
    choice.setPatientSignupChoice("new");
    draft.savePatientSignupDraft("new", { firstName: "Demo" });
  });
  await page.clock.fastForward(30 * 60 * 1000 + 1);
  const stored = await page.evaluate(() => ({
    draft: sessionStorage.getItem("eopd_patient_signup_draft"),
    choice: sessionStorage.getItem("eopd_patient_signup_choice"),
  }));
  expect(stored).toEqual({ draft: null, choice: null });
});

test("a pending record claim takes precedence over the signup choice", async ({ page }) => {
  await page.goto("/signup");
  const destinations = await page.evaluate(async () => {
    sessionStorage.setItem("eopd_patient_signup_choice", "old");
    const { getSignupCompletionPath } = await import("/src/utils/auth.js");
    return [
      getSignupCompletionPath({ role: "PATIENT", profileComplete: false, pendingRecordClaim: true }),
      getSignupCompletionPath({ role: "PATIENT", profileComplete: false, pendingRecordClaim: false }),
      getSignupCompletionPath({ role: "PATIENT", profileComplete: true, pendingRecordClaim: false }),
      getSignupCompletionPath({ role: "DOCTOR", profileComplete: false }),
    ];
  });
  expect(destinations).toEqual([
    "/patient/link-record",
    "/patient/profile",
    "/patient/dashboard",
    "/doctor/dashboard",
  ]);
});

test("personnel invitation continuation bypasses the public patient choice", async ({ page }) => {
  await page.goto("/signup/continue");
  await expect(page.getByRole("heading", { name: "Have you visited this hospital before?" })).toHaveCount(0);
  if (!hasRealClerkPublishableKey()) {
    await expect(page.getByText("Registration is not configured")).toBeVisible();
  }
});

test("authentication pages open public legal documents", async ({ page }) => {
  await page.goto("/login");
  if (!hasRealClerkPublishableKey()) {
    await expect(page.getByText("Sign-in is not configured")).toBeVisible();
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { name: "Privacy Notice", level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Your data privacy rights/ })).toBeVisible();
    await page.goto("/terms");
    await expect(page.getByRole("heading", { name: "Terms and Conditions", level: 1 })).toBeVisible();
    return;
  }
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
  if (hasRealClerkPublishableKey()) {
    await expect(page.getByRole("heading", { name: "Have you visited this hospital before?" })).toBeVisible();
    await page.getByRole("button", { name: /New patient/ }).click();
    await expect(page.getByRole("heading", { name: "Patient information" })).toBeVisible();
  } else {
    await expectClerkOrConfigurationMessage(page, "sign-up");
  }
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
