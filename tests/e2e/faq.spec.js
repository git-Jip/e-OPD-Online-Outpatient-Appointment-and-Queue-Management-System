import { expect, test } from "@playwright/test";

/* The public FAQ page, for .agents/features/20261005-public-faq-page.

   Every test loads a public route only, so like landing-layout.spec.js this
   needs no Clerk publishable key. */

const GROUPS = ["Registration", "Your visit", "Payments and documents"];

/* AC5. The page must describe how the SYSTEM works and must never state a fact
   about the hospital itself, because none of those facts exist in this
   repository. This catches the obvious shapes; it cannot catch a plausible
   invented sentence, which is why the plan also requires a human to read each
   answer against its cited source. */
const FORBIDDEN = [
  /opening hours/i,
  /consultation fee/i,
  /₱\s*\d/,
  /\bphp\s*\d/i,
  /\bdepartment of\b/i,
  /\bhotline\b/i,
  /\bcontact number\b/i,
  /\b\d{4}\s*-\s*\d{4}\b/, // a phone-number shape
];

/* AC1 */
test("/faq is public and renders without a session", async ({ page }) => {
  await page.goto("/faq");

  await expect(
    page.getByRole("heading", { name: "Frequently asked questions" }),
  ).toBeVisible();
  await expect(page.locator("header.public-navbar").getByRole("link", { name: "Sign Up", exact: true })).toHaveCount(0);
  await expect(page.locator("header.public-navbar").getByRole("link", { name: "Sign In", exact: true })).toBeVisible();
});

/* AC2 */
test("the questions are grouped under exactly three headings", async ({
  page,
}) => {
  await page.goto("/faq");

  const headings = page.locator(".legal-document h2");
  await expect(headings).toHaveCount(3);
  await expect(headings).toHaveText(GROUPS);
});

/* AC3, AC4. Native details/summary: the answer is absent from the
   accessibility tree while collapsed, and the row is operable by keyboard
   alone. */
test("each question expands and collapses by keyboard", async ({ page }) => {
  await page.goto("/faq");

  const rows = page.locator(".legal-document details");
  await expect(rows.first()).toBeVisible();
  const count = await rows.count();
  expect(count).toBeGreaterThanOrEqual(12);

  const first = rows.first();
  const answer = first.locator("p");
  const answerText = (await answer.textContent()).trim();

  await expect(answer).toBeHidden();
  expect(await first.ariaSnapshot()).not.toContain(answerText);

  await first.locator("summary").focus();
  const outline = await first.locator("summary").evaluate((summary) => {
    const style = globalThis.getComputedStyle(summary);
    return { style: style.outlineStyle, width: parseFloat(style.outlineWidth) };
  });
  expect(outline.style).not.toBe("none");
  expect(outline.width).toBeGreaterThanOrEqual(2);
  await page.keyboard.press("Enter");
  await expect(answer).toBeVisible();
  expect(await first.ariaSnapshot()).toContain(answerText);

  await page.keyboard.press("Enter");
  await expect(answer).toBeHidden();
  expect(await first.ariaSnapshot()).not.toContain(answerText);
});

/* AC5 */
test("the page states no hospital facts", async ({ page }) => {
  await page.goto("/faq");

  // textContent includes answers inside closed <details> rows.
  const text = await page.locator(".legal-document").textContent();

  for (const pattern of FORBIDDEN) {
    expect(text, `FAQ must not state ${pattern}`).not.toMatch(pattern);
  }
});

/* AC6 */
test("the landing footer and the shared links both reach /faq", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.locator("footer").getByRole("link", { name: "FAQ" }),
  ).toHaveAttribute("href", "/faq");

  // LegalLinks renders on the legal pages.
  await page.goto("/terms");
  await expect(
    page.getByRole("navigation", { name: "Public pages" }).getByRole("link", {
      name: "FAQ",
    }),
  ).toHaveAttribute("href", "/faq");
});

/* AC7. Including pages that pass no section anchors -- the case an entry in
   PUBLIC_NAV_SECTIONS could not have covered. */
test("the public header links to /faq on every public page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });

  for (const path of ["/", "/terms", "/privacy", "/faq"]) {
    await page.goto(path);
    await expect(
      page.locator("header.public-navbar").getByRole("link", { name: "FAQ" }),
      `${path} should expose an FAQ link in the header`,
    ).toBeVisible();
  }

  await page.setViewportSize({ width: 320, height: 844 });
  for (const path of ["/", "/terms", "/privacy", "/faq"]) {
    await page.goto(path);
    const header = page.locator("header.public-navbar");
    await header.getByRole("button", { name: "Open menu" }).click();
    await expect(
      header.getByRole("link", { name: "FAQ" }),
      `${path} should expose an FAQ link in its mobile header menu`,
    ).toBeVisible();
  }
});

/* AC8. The reason /faq is a Link and not an entry in PUBLIC_NAV_SECTIONS: that
   array renders raw <a href>, which reloads the document and remounts the app.
   A marker set on window survives a client-side navigation and does not survive
   a reload. */
test("the header FAQ link navigates without reloading the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");

  await expect(page.locator("header.public-navbar").getByRole("link", { name: "FAQ" })).toBeVisible();

  await page.evaluate(() => {
    globalThis.__eopdNavigationMarker = "set-before-navigation";
  });

  await page
    .locator("header.public-navbar")
    .getByRole("link", { name: "FAQ" })
    .click();

  await expect(page).toHaveURL(/\/faq$/);
  await expect(
    page.getByRole("heading", { name: "Frequently asked questions" }),
  ).toBeVisible();

  const marker = await page.evaluate(
    () => globalThis.__eopdNavigationMarker ?? null,
  );
  expect(marker, "a full page reload would have cleared this").toBe(
    "set-before-navigation",
  );

  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/terms");
  await expect(page.locator("header.public-navbar").getByRole("button", { name: "Open menu" })).toBeVisible();
  await page.evaluate(() => {
    globalThis.__eopdNavigationMarker = "set-before-mobile-navigation";
  });
  const mobileHeader = page.locator("header.public-navbar");
  await mobileHeader.getByRole("button", { name: "Open menu" }).click();
  await mobileHeader.getByRole("link", { name: "FAQ" }).click();
  await expect(page).toHaveURL(/\/faq$/);
  const mobileMarker = await page.evaluate(
    () => globalThis.__eopdNavigationMarker ?? null,
  );
  expect(mobileMarker, "the mobile link must not reload the page").toBe(
    "set-before-mobile-navigation",
  );
});

/* AC9 */
test("/faq uses the same shell as the legal pages, without their date line", async ({
  page,
}) => {
  await page.goto("/faq");
  await expect(page.locator(".legal-document")).toHaveCount(1);
  await expect(page.getByText(/Effective date:/)).toHaveCount(0);

  // The legal pages keep theirs.
  await page.goto("/terms");
  await expect(page.getByText(/Effective date:/)).toHaveCount(1);
});

/* AC10 */
test("/faq has no horizontal overflow at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/faq");

  const overflow = await page.evaluate(() => {
    const root = globalThis.document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);
  await expect(page.locator("header.public-navbar").getByRole("link", { name: "Sign Up", exact: true })).toHaveCount(0);
});
