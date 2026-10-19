import { expect, test } from "@playwright/test";

/* Layout guarantees for the public landing page, for
   .agents/features/20260929-landing-portal-entrance.

   Every test here loads `/` and nothing else, so unlike auth-smoke.spec.js it
   needs no Clerk publishable key: the landing page renders the same signed out
   whether or not Clerk is configured. */

/* Mirrors the `preparation` array in client/src/pages/LandingPage.jsx. If that
   copy changes, this list changes with it -- the point of the assertion is that
   the items survived folding the old About section into Before you visit. */
const PREPARATION = [
  "Use an active contact number for updates.",
  "Prepare your patient information and valid ID.",
  "Bring priority documents if you qualify.",
  "Review your appointment details before submitting.",
];

const ADDRESS = "Balayan-Batangas Rd, Balayan, Batangas";

/* AC2. 1280x720 is Chromium's default and is set explicitly so the assertion
   does not silently start measuring a different viewport if playwright.config
   ever gains one. */
test("both doors are above the fold at 1280x720", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");

  /* Scoped to the hero, which also keeps `Sign in` from matching the navbar's
     `Sign In` -- getByRole name matching is case-insensitive without `exact`. */
  const hero = page.locator("main.landing-page > section").first();

  await expect(
    hero.getByRole("link", { name: "Register a visit" }),
  ).toBeInViewport();
  await expect(hero.getByRole("link", { name: "Sign in" })).toBeInViewport();
});

/* AC3: equal weight is equal geometry, not equal fill. Both doors are links in
   the same row, neither a bare text link. */
test("both doors are controls of the same size", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");

  const hero = page.locator("main.landing-page > section").first();
  const book = hero.getByRole("link", { name: "Register a visit" });
  const signIn = hero.getByRole("link", { name: "Sign in" });

  const [bookBox, signInBox] = await Promise.all([
    book.boundingBox(),
    signIn.boundingBox(),
  ]);

  expect(bookBox).not.toBeNull();
  expect(signInBox).not.toBeNull();
  expect(Math.abs(bookBox.height - signInBox.height)).toBeLessThanOrEqual(1);

  const weights = await Promise.all(
    [book, signIn].map((link) =>
      link.evaluate(
        (node) => globalThis.getComputedStyle(node).fontWeight,
      ),
    ),
  );
  expect(weights[0]).toBe(weights[1]);
});

/* AC1. */
test("the page is four content sections and a footer", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator("main.landing-page > section")).toHaveCount(4);
  await expect(page.locator("main.landing-page > footer")).toHaveCount(1);
});

/* U5, U6 (plan 3): an asymmetric hero over centred sections. The hero headline
   is deliberately NOT centred -- plan 2 centred it and the user rejected that --
   while the three sections below still are. Both halves are asserted here so
   neither can drift back without failing. */
test("the hero is left-aligned and the section headings are centred", async ({
  page,
}) => {
  await page.goto("/");

  const hero = page.locator("main.landing-page > section").first();
  await expect(hero.locator("h1")).not.toHaveCSS("text-align", "center");

  for (const id of ["#what-you-can-do", "#how-it-works", "#before-you-visit"]) {
    await expect(page.locator(`${id} h2`)).toHaveCSS("text-align", "center");
  }
});

/* U5 (plan 3): the hero photograph runs past the right edge of the viewport.
   The bleed depends on `overflow-x-hidden` on `main` -- without it the whole
   page gains a horizontal scrollbar, which the desktop overflow assertion
   below is there to catch. The 390px overflow test near the bottom of this file
   does not cover it, because below `lg` the photo is an ordinary plate. */
test("the hero photo bleeds past the right edge without scrolling the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");

  const photo = page.locator("main.landing-page > section").first().locator("img");
  const box = await photo.boundingBox();

  expect(box.x + box.width).toBeGreaterThan(1280);

  const overflow = await page.evaluate(() => {
    const root = globalThis.document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);
});

/* U3, U4 (plan 2): the capability section is a bento of white tiles, each
   carrying one line icon, on the #f5f5f7 band.

   The band assertion is the one that earns its place: the tiles are white
   *because* the section behind them is grey. Anyone who makes the tiles
   `bg-canvas-muted`, or flips the section to white, renders six invisible
   panels, and nothing else here would catch it. */
test("the capability section is three white tiles on the grey band", async ({
  page,
}) => {
  await page.goto("/");

  const band = page.locator("#what-you-can-do");
  await expect(band).toHaveCSS("background-color", "rgb(245, 245, 247)");

  const tiles = band.locator("article");
  await expect(tiles).toHaveCount(3);

  for (let index = 0; index < 3; index += 1) {
    const tile = tiles.nth(index);
    await expect(tile).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(tile.locator("svg")).toHaveCount(1);
  }
});

/* AC4. The five Unsplash placeholders are gone, so the page must not depend on
   an external image host being reachable. */
test("no placeholder photography is requested", async ({ page }) => {
  const placeholders = [];
  page.on("request", (request) => {
    if (request.url().includes("images.unsplash.com")) {
      placeholders.push(request.url());
    }
  });

  await page.goto("/", { waitUntil: "networkidle" });

  expect(placeholders).toEqual([]);
});

/* AC7. */
test("every header anchor resolves to a section on the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");

  const links = page.locator('nav[aria-label="Site sections"] a');
  await expect(links).toHaveCount(3);

  const hrefs = await links.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("href")),
  );

  for (const href of hrefs) {
    expect(href).toMatch(/^#/);

    const resolved = await page.evaluate(
      (selector) => globalThis.document.querySelector(selector) !== null,
      href,
    );
    expect(resolved, `${href} should resolve to an element`).toBe(true);
  }
});

/* AC7, the half a resolving href does not prove: clicking a header anchor has
   to actually move the page, and `.public-anchor-offset` has to keep the
   landed section clear of the fixed header. */
test("clicking a header anchor scrolls its section clear of the header", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");

  const header = page.locator("header.public-navbar");
  const links = page.locator('nav[aria-label="Site sections"] a');
  const count = await links.count();

  for (let index = 0; index < count; index += 1) {
    await page.goto("/");
    const link = links.nth(index);
    const href = await link.getAttribute("href");

    await link.click();

    const target = page.locator(href);
    await expect(target).toBeInViewport();

    const [targetBox, headerBox] = await Promise.all([
      target.locator("p, h2").first().boundingBox(),
      header.boundingBox(),
    ]);

    expect(
      targetBox.y,
      `${href} should land below the fixed header`,
    ).toBeGreaterThanOrEqual(headerBox.y + headerBox.height - 1);
  }
});

/* AC6. */
test("before you visit keeps the preparation items and the address", async ({
  page,
}) => {
  await page.goto("/");

  const beforeYouVisit = page.locator("#before-you-visit");
  await expect(beforeYouVisit).toBeVisible();
  await expect(beforeYouVisit.getByText(ADDRESS)).toBeVisible();

  for (const item of PREPARATION) {
    await expect(beforeYouVisit.getByText(item)).toBeVisible();
  }
});

/* Plan 5: the mobile layout is designed, not inherited. Two assertions, because
   these are the two things that made the 390px view read as a shrunken desktop
   page: the doors stacked as full-width slabs, and the photograph floating in
   gutters. */
test("at 390px the doors share one row and the photo runs edge to edge", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  const hero = page.locator("main.landing-page > section").first();

  const [book, signIn] = await Promise.all([
    hero.getByRole("link", { name: "Register a visit" }).boundingBox(),
    hero.getByRole("link", { name: "Sign in" }).boundingBox(),
  ]);

  expect(Math.abs(book.y - signIn.y), "doors should sit on one row").toBeLessThanOrEqual(1);

  const photo = await hero.locator("img").boundingBox();
  expect(photo.x).toBeLessThanOrEqual(0);
  expect(photo.width).toBeGreaterThanOrEqual(390);
});

/* U8 (plan 6): the header shows the hospital's real logo, not a redrawn cross.
   The height floor is the point of the plan -- the lockup carries a three-line
   wordmark, and below roughly 56px it stops reading. */
test("the public header shows the real logo at a legible size", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");

  const logo = page.locator("header.public-navbar img");
  await expect(logo).toHaveCount(1);
  await expect(logo).toHaveAttribute("src", /logo-full/);

  /* Measure the VISIBLE lockup, not the <img>. The artwork is deliberately
     oversized and clipped by its crop box, so the img's own height is ~174px
     and asserting on it would pass even if the logo rendered at 4px. */
  const lockup = page.locator("header.public-navbar a > div").first();
  const box = await lockup.boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThan(box.height); // a horizontal lockup, not a square mark
});

/* U10 removed the "e-OPD" text beside the logo, so the home link has no text
   child at all. Without an explicit aria-label it would have no accessible
   name -- this is the one accessibility regression that change can cause. */
test("the public home link has an accessible name without visible text", async ({
  page,
}) => {
  await page.goto("/");

  const home = page.locator("header.public-navbar a").first();
  await expect(home).toHaveAttribute("href", "/");
  await expect(home).toHaveAccessibleName(/e-OPD/i);
  await expect(home).not.toContainText("e-OPD");
});

/* U9: the auth shell carries the real logo too. */
test("the auth header shows the real logo", async ({ page }) => {
  await page.goto("/login");

  const logo = page.locator("header img");
  await expect(logo.first()).toHaveAttribute("src", /logo-full/);
});

/* 320px is the stated minimum (styles.css) and the width the header's budget is
   tightest at: the logo and the controls take about 260 of 280 available. */
test("the header survives the 320px minimum width", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");

  const overflow = await page.evaluate(() => {
    const root = globalThis.document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);
});

/* New coverage: `/` had no overflow test, only /terms and /privacy. */
test("the landing page has no horizontal overflow at 390px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  const overflow = await page.evaluate(() => {
    const root = globalThis.document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });

  expect(overflow).toBeLessThanOrEqual(1);
});
