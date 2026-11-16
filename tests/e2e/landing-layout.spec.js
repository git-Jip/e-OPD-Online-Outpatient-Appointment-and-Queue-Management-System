import { expect, test } from "@playwright/test";

/* Public landing presentation and navigation guarantees. These checks use
   public routes and do not require an authenticated account. */

const SERVICES = [
  "Clinical Chemistry",
  "Clinical Microscopy",
  "ECG",
  "General Medicine",
  "Hematology Tests",
  "Internal Medicine",
  "Obstetrics and Gynecology",
  "Pediatrics",
  "Surgery",
  "X-ray",
];

/* 1280x720 is Chromium's default and is set explicitly so the assertion
   does not silently start measuring a different viewport if playwright.config
   ever gains one. */
test("the hero omits Create Account while Sign In stays in the header at 1280x720", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");

  const hero = page.locator("main.landing-page > section").first();
  const header = page.locator("header.public-navbar");

  const signUp = hero.getByRole("link", { name: "Create Account", exact: true });
  await expect(signUp).toHaveCount(0);
  await expect(hero.getByRole("button")).toHaveCount(0);
  await expect(header.getByRole("link", { name: "Sign In", exact: true })).toBeInViewport();
  await expect(header.getByRole("link", { name: "Sign Up", exact: true })).toHaveCount(0);
});

/* AC1. */
test("the page keeps five content sections including patient feedback and a footer", async ({ page }) => {
  await page.goto("/");

  await expect(page.locator("main.landing-page > section")).toHaveCount(5);
  await expect(page.getByRole("region", { name: "Patient feedback", exact: true })).toBeVisible();
  await expect(page.locator("main.landing-page > footer")).toHaveCount(1);
});

test("the desktop hero is white and places the introduction beside the collage", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");

  const hero = page.locator("main.landing-page > section").first();
  const heading = hero.locator("h1");
  const collage = hero.locator(".landing-hero-collage");
  await expect(hero).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(heading).toHaveCSS("text-align", "left");
  await expect(collage).toBeVisible();

  const [headingBox, collageBox] = await Promise.all([heading.boundingBox(), collage.boundingBox()]);
  expect(headingBox.x + headingBox.width).toBeLessThanOrEqual(collageBox.x + 1);
  expect(headingBox.y).toBeLessThan(collageBox.y + collageBox.height);
  expect(headingBox.y + headingBox.height).toBeGreaterThan(collageBox.y);

  for (const id of ["#what-you-can-do", "#how-it-works", "#services"]) {
    await expect(page.locator(`${id} h2`)).toHaveCSS("text-align", "center");
  }
});

test("the desktop collage loads three distinct local hospital photographs with descriptions", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");

  const photos = page.locator(".landing-hero-collage img");
  await expect(photos).toHaveCount(3);
  await expect.poll(() => photos.evaluateAll((nodes) => nodes.every((node) => node.complete && node.naturalWidth > 0))).toBe(true);
  for (const photo of await photos.all()) {
    await expect(photo).toBeVisible();
    await expect(photo).toHaveAttribute("alt", /\S+/);
  }
  const sources = await photos.evaluateAll((nodes) => nodes.map((node) => node.currentSrc));
  expect(new Set(sources).size).toBe(3);
  expect(sources.every((source) => new URL(source).origin === new URL(page.url()).origin)).toBe(true);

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
   `bg-canvas-muted`, or flips the section to white, renders three invisible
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

  const navigation = page.getByRole("navigation", { name: "Site sections" });
  const links = navigation.getByRole("link");
  await expect(links).toHaveCount(3);
  await expect(navigation.getByRole("link", { name: "Services", exact: true })).toHaveAttribute("href", "#services");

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

test("the Services gallery loads local photos and offers keyboard and reduced-motion browsing", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");

  const services = page.locator("#services");
  await expect(services.getByRole("heading", { name: "Services", exact: true })).toBeVisible();
  await expect(services.getByRole("button")).toHaveCount(0);
  const gallery = services.locator(".landing-service-gallery");
  await expect(gallery).toHaveAttribute("tabindex", "0");
  const group = gallery.locator(".landing-service-group").first();
  await expect(group.locator("figcaption")).toHaveText(SERVICES);
  const photos = group.locator("img");
  await expect(photos).toHaveCount(SERVICES.length);
  await gallery.scrollIntoViewIfNeeded();
  const track = gallery.locator(".landing-service-track");
  await expect(track).not.toHaveCSS("animation-name", "none");

  await gallery.focus();
  await expect(gallery).toBeFocused();
  await expect(gallery).toHaveCSS("overflow-x", "auto");
  await expect(track).toHaveCSS("animation-name", "none");
  const duplicate = gallery.locator('.landing-service-group[aria-hidden="true"]');
  await expect(duplicate).toBeHidden();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => gallery.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
  for (const photo of await photos.all()) {
    await photo.scrollIntoViewIfNeeded();
    await expect.poll(() => photo.evaluate((item) => item.complete && item.naturalWidth > 0 && new URL(item.currentSrc).origin === globalThis.location.origin)).toBe(true);
  }

  await gallery.blur();
  await expect(track).not.toHaveCSS("animation-name", "none");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(duplicate).toBeHidden();
  await expect(track).toHaveCSS("animation-name", "none");
  await expect(gallery).toHaveCSS("overflow-x", "auto");
});

test("at 390px the hero centres its introduction and keeps the collage inside the screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  const hero = page.locator("main.landing-page > section").first();

  const signUp = hero.getByRole("link", { name: "Create Account", exact: true });
  await expect(signUp).toHaveCount(0);
  await expect(hero.getByRole("button")).toHaveCount(0);
  await expect(
    page.locator("header.public-navbar").getByRole("link", { name: "Sign In", exact: true }),
  ).toBeInViewport();

  await expect(hero.locator("h1")).toHaveCSS("text-align", "center");
  const collage = hero.locator(".landing-hero-collage");
  await expect(collage).toBeVisible();
  const photos = collage.locator("img");
  await expect(photos).toHaveCount(3);
  for (const photo of await photos.all()) {
    await expect(photo).toBeVisible();
    const box = await photo.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width).toBeLessThanOrEqual(391);
  }
});

test("the hero staggers text entrance and presents it immediately with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");

  const copy = page.locator(".landing-hero-copy");
  const text = [copy.locator("h1"), copy.locator(".landing-hero-description"), copy.getByRole("link")];
  for (const element of text) {
    await expect(element).not.toHaveCSS("animation-name", "none");
  }
  const delays = await Promise.all(text.map((element) =>
    element.evaluate((node) => Number.parseFloat(globalThis.getComputedStyle(node).animationDelay)),
  ));
  expect(delays[1]).toBeGreaterThan(delays[0]);
  expect(delays[2]).toBeGreaterThan(delays[1]);

  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const element of text) {
    await expect(element).toHaveCSS("animation-name", "none");
    await expect(element).toHaveCSS("opacity", "1");
  }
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
