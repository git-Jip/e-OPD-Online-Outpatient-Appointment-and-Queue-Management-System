import { expect, test } from "@playwright/test";

const health = { status: "ok", service: "e-OPD API" };
const installControl = (page) => page.getByRole("button", { name: "Install e-OPD", exact: true });

async function openSignIn(page) {
  await page.route("**/api/health", (route) => route.fulfill({ json: health }));
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Sign in to e-OPD" })).toBeVisible();
}

async function offerInstall(page, { outcome = "dismissed", failure = false } = {}) {
  return page.evaluate(({ choice, fails }) => {
    const offer = new Event("beforeinstallprompt", { cancelable: true });
    globalThis.installPromptCalls = 0;
    offer.prompt = async () => {
      globalThis.installPromptCalls += 1;
      if (fails) throw new Error("Installation unavailable");
      return { outcome: choice };
    };
    offer.userChoice = Promise.resolve({ outcome: choice });
    globalThis.dispatchEvent(offer);
    return offer.defaultPrevented;
  }, { choice: outcome, fails: failure });
}

async function emulateAppleBrowser(page, tablet = false) {
  await page.addInitScript(({ isTablet }) => {
    Object.defineProperty(navigator, "userAgent", { configurable: true, value: isTablet
      ? "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15"
      : "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1" });
    Object.defineProperty(navigator, "platform", { configurable: true, value: isTablet ? "MacIntel" : "iPhone" });
    Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 5 });
  }, { isTablet: tablet });
}

test("an install offer received before the online app loads waits for a user click", async ({ page }) => {
  let releaseHealth;
  const pendingHealth = new Promise((resolve) => { releaseHealth = resolve; });
  await page.route("**/api/health", async (route) => {
    await pendingHealth;
    await route.fulfill({ json: health });
  });
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Checking connection…", { exact: true })).toBeVisible();
  expect(await offerInstall(page)).toBe(true);
  expect(await page.evaluate(() => globalThis.installPromptCalls)).toBe(0);
  releaseHealth();
  await expect(installControl(page)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await installControl(page).click();
  expect(await page.evaluate(() => globalThis.installPromptCalls)).toBe(1);
  await expect(installControl(page)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("an installed app hides installation and ignores later offers", async ({ page }) => {
  await openSignIn(page);
  await offerInstall(page, { outcome: "accepted" });
  await expect(installControl(page)).toBeVisible();
  await installControl(page).click();
  await page.evaluate(() => globalThis.dispatchEvent(new Event("appinstalled")));
  await offerInstall(page);
  await expect(installControl(page)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a standalone session keeps installation hidden after leaving standalone mode", async ({ page }) => {
  await page.addInitScript(() => {
    const originalMatchMedia = globalThis.matchMedia.bind(globalThis);
    const standaloneQuery = originalMatchMedia("(display-mode: standalone)");
    let standalone = true;
    Object.defineProperty(standaloneQuery, "matches", { get: () => standalone });
    globalThis.matchMedia = (query) => query === "(display-mode: standalone)"
      ? standaloneQuery : originalMatchMedia(query);
    globalThis.setTestStandalone = (value) => {
      standalone = value;
      standaloneQuery.dispatchEvent(new Event("change"));
    };
  });
  await openSignIn(page);
  await offerInstall(page);
  await expect(installControl(page)).toHaveCount(0);
  await page.evaluate(() => globalThis.setTestStandalone(false));
  await offerInstall(page);
  await expect(installControl(page)).toHaveCount(0);
});

test("an open browser hides its install control when standalone mode begins", async ({ page }) => {
  await page.addInitScript(() => {
    const originalMatchMedia = globalThis.matchMedia.bind(globalThis);
    const standaloneQuery = originalMatchMedia("(display-mode: standalone)");
    let standalone = false;
    Object.defineProperty(standaloneQuery, "matches", { get: () => standalone });
    globalThis.matchMedia = (query) => query === "(display-mode: standalone)"
      ? standaloneQuery : originalMatchMedia(query);
    globalThis.enterTestStandalone = () => {
      standalone = true;
      standaloneQuery.dispatchEvent(new Event("change"));
    };
  });
  await openSignIn(page);
  await offerInstall(page);
  await expect(installControl(page)).toBeVisible();
  await page.evaluate(() => globalThis.enterTestStandalone());
  await expect(installControl(page)).toHaveCount(0);
});

for (const device of ["iPhone", "iPad"]) {
  test(`${device} offers manual installation only on request with keyboard-accessible help`, async ({ page }) => {
    await emulateAppleBrowser(page, device === "iPad");
    await page.setViewportSize({ width: device === "iPad" ? 820 : 390, height: 844 });
    await openSignIn(page);
    await expect(installControl(page)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await installControl(page).click();
    const dialog = page.getByRole("dialog", { name: "Install e-OPD" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Share", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Add to Home Screen", { exact: true })).toBeVisible();
    await expect(dialog.getByText("An internet connection is still required", { exact: false })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("button", { name: "Done", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(installControl(page)).toBeFocused();
    const overflow = await page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
}

test("an iOS standalone app has no manual install help", async ({ page }) => {
  await emulateAppleBrowser(page);
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await openSignIn(page);
  await expect(installControl(page)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("queue displays suppress native offers and manual install controls", async ({ page }) => {
  await emulateAppleBrowser(page);
  await page.route("**/api/health", (route) => route.fulfill({ json: health }));
  await page.goto("/secretary/queue-display");
  await expect(page.getByText("Display unavailable", { exact: true })).toBeVisible();
  expect(await offerInstall(page)).toBe(true);
  await expect(installControl(page)).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Install e-OPD" })).toHaveCount(0);
  expect(await page.evaluate(() => globalThis.installPromptCalls)).toBe(0);
});

test("a failed native install offers a dismissible browser fallback", async ({ page }) => {
  await openSignIn(page);
  await offerInstall(page, { failure: true });
  await installControl(page).click();
  const dialog = page.getByRole("dialog", { name: "Install e-OPD" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("The browser could not open the installation prompt.")).toBeVisible();
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(dialog).toHaveCount(0);
});
