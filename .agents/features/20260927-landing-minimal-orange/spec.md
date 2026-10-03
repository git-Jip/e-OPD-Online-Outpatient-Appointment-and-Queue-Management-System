---
artifact: spec
schema: 1
feature: 20260927-landing-minimal-orange
revision: 3
status: spec-approved
risk: standard
---

# Landing page: minimal layout, orange-led palette

- Feature id: 20260927-landing-minimal-orange
- Revision: 3
- Status: spec-approved
- Risk lane: standard
- Approved by: user, 2026-09-27
- Related decisions: none

## Problem

The landing page is visually heavy and reads as an all-green page, even though
orange is half of the hospital's logo and the user wants it to lead. The design
system was deliberately built green-first, so making orange primary is not a
token swap: the orange ramp is too short to be a primary, and the neutral greys
are green-tinted, which makes orange read muddy on every surface.

Facts found in the code:

- `client/src/pages/LandingPage.jsx` is 371 lines across 8 sections and uses
  **39** shadow utilities (`shadow-xl` x8, `shadow-2xl` x6, plus 14 tinted
  `shadow-brand-deep-950/*`).
- It uses **5** gradients: the hero scrim (`LandingPage.jsx:77`), a feature icon
  tile (`:183`), the full-bleed services band (`:197`), a step badge (`:250`),
  and the closing CTA card (`:333`).
- Orange appears exactly **once**, on one eyebrow label (`LandingPage.jsx:120`).
- `client/src/styles.css:15-17` documents that `accent` (orange) is barred from
  any stateful surface, because at 27 degrees it sits within a few degrees of
  the `pending` amber status ramp.
- The orange ramp has only 4 steps: 400, 500, 600, 700 (`styles.css:58-61`).
  Green has 11 (50-950, `styles.css:27-37`).
- Neutrals are green-tinted: `--color-ink: #1a3325`, `--color-canvas: #f4faf5`,
  `--color-hairline: #d7e9db` (`styles.css:139-146`).
- Measured contrast against white text: `accent-600` (#dd6108) is **3.6:1**,
  which fails WCAG AA. `accent-700` (#b34d08) is **5.3:1**. The logo orange
  `accent-500` (#f87810) carrying **dark** text measures **~6.5:1**.
- Section padding is off-rhythm: `py-14` on features, `py-16` elsewhere,
  `pb-16` on the last two sections.
- `.primary-action` (`styles.css:336`) is a shared class used in **30** files,
  so it is out of scope for a landing-only change.
- `PublicNavbar` is shared by `LandingPage.jsx` and `pages/legal/LegalPages.jsx`
  and is lightly styled (one `shadow-sm`, one `brand-100`).

## Decisions

| # | Question | Decision | Why |
| --- | --- | --- | --- |
| D1 | Risk lane | Standard | No auth, money or schema; visual change with real regression surface. |
| D2 | Scope | Landing page only, plus the token additions it needs | Repainting all 53 `brand-*` files is its own feature. |
| D3 | How far "orange is main" goes | Orange owns buttons, CTAs and emphasis; green owns section backgrounds and chrome; status colours untouched | Flips the hierarchy while respecting the documented `pending` collision. |
| D4 | Shadow replacement | One `shadow-sm` level on raised cards; everything else becomes a hairline border | Borders carry structure in a minimal design; one soft level still lifts a card. |
| D5 | Green-tinted neutrals | Replace with pure neutral grey on the landing page | Orange must be the only warm thing on the page to read as primary. |
| D6 | Hero photo | Keep the photo, replace the 3-stop scrim with one flat overlay | Keeps the imagery and the contrast guarantee without a gradient. |
| D7 | Layout balance | One vertical rhythm (`py-16`), one container width, one gutter scale, one heading scale | Fixes the measurable inconsistencies first. |
| D8 | The two dark gradient bands | Services becomes a flat deep-green band; the closing CTA becomes a light card with an orange button | Two dark green bands give green most of the page's weight, which fights D3. |
| D9 | Primary button colour | **Superseded in r3.** White label on `--color-accent-cta` `#c25400`, measured 4.60:1 | User asked for white button text. White on the logo orange is 2.7:1 and fails AA, so the fill darkened with it; `#c25400` keeps the fill vivid at the same ratio Apple's own `#0071e3` hits, rather than going brown like `700`. |
| D10 | Neutral grey family | Pure neutral, no temperature | Warm greys would quietly undo D5's effect. |
| D11 | Shared navbar | Restyle it; legal pages inherit | The spill is two utility classes; a green navbar over an orange page looks unfinished. |
| D12 | Orange ramp scope | Build out the full 50-950 scale | A partial ramp is how one-off hex values creep back in. |
| D13 | Landing CTA class | New landing-scoped class, not a change to `.primary-action` | `.primary-action` is used in 30 files; changing it breaks D2. |
| D14 | Visual language | Apple: semibold caps the weight scale, tracking-tight headlines, pill controls, no letterspaced caps, py-28 rhythm | Asked for mid-implementation. Supersedes D7's heading/rhythm detail. |
| D15 | Backgrounds | White and `#f5f5f7` only. Green and orange are never a field colour | Asked for mid-implementation. Supersedes D6 and D8, which both used a green field. |
| D16 | Hero treatment | White section; the hospital photograph is held inside a rounded plate beside the headline, with no overlay at all | Follows D15: with no green wash the photo cannot be a text bed, so it becomes an object. |
| D17 | Green and orange roles | Orange = action and emphasis (controls, the headline's turn phrase, eyebrows, numerals). Green = affirmation and support (live dot, ticks, returning-patient path) | Asked for mid-implementation: "use green and orange properly". |
| D18 | Card density | Cards removed; the page is image-led. Separation comes from the white/`#f5f5f7` alternation and rules, not boxes | Asked for mid-implementation. Supersedes D4's hairline-border rule. |
| D19 | Photography | Unsplash CDN placeholders, every URL verified 200, isolated in one `features`/`shot()` block for one-line replacement | Asked for mid-implementation ("use cdn images for now"); explicitly interim. |
| D20 | Public navbar | Converted to white with dark text; `.public-navbar-solid` is white, and the readability scrim is deleted | Follows D15: a green bar would be the largest brand field on a page whose point is that green is an accent. |
| D21 | Navbar section links | The rounded pill container behind Features/Services/Process/About is removed; the links are plain text | Asked for in r3. One less enclosed shape, consistent with D18. |

## Out of scope

- Repainting dashboards, auth pages or any workspace surface: D2 keeps this to
  the landing page. The 53 `brand-*` files stay green.
- Changing `.primary-action`, `.surface-card`, `.soft-pill` or any other shared
  component class: D13.
- Changing any status ramp (`success`, `pending`, `danger`, `info`, `active`):
  D3 preserves the `pending` collision rule at `styles.css:15`.
- Rebalancing content itself (equal column counts, equal card heights): deferred
  until the new rhythm can be seen.

## Acceptance criteria

- AC1: THE SYSTEM SHALL render the landing page with zero CSS gradients.
- AC2: THE SYSTEM SHALL use no shadows on landing-page content; separation
  SHALL come from the white/`#f5f5f7` alternation and rules.
- AC3: WHEN a visitor views the landing page, THE SYSTEM SHALL present the
  primary calls to action as white text on orange `#c25400`, at 4.5:1 or better.
- AC4: THE SYSTEM SHALL keep every landing-page section at `py-20 sm:py-28`
  vertical rhythm, one `max-w-7xl` container and one horizontal gutter scale.
- AC10: IF an element paints a background, THEN THE SYSTEM SHALL paint it white
  or `#f5f5f7`; green and orange SHALL appear only as type, marks and controls.
- AC5: THE SYSTEM SHALL render the hero photograph inside a rounded plate on a
  white section, with no overlay, and hero text on white meeting 4.5:1.
- AC6: THE SYSTEM SHALL expose an orange ramp with all 11 steps (50-950).
- AC7: IF a colour is a status colour (`success`, `pending`, `danger`, `info`,
  `active`), THEN THE SYSTEM SHALL leave it unchanged.
- AC8: THE SYSTEM SHALL leave `.primary-action` and every other shared component
  class unchanged, so non-landing pages render exactly as before.
- AC9: THE SYSTEM SHALL scope the neutral-grey override to the landing page
  subtree, so global `--color-ink` and `--color-canvas` are unchanged.

## Non-functional and operational checks

| Area | Requirement or `not applicable` with reason | Evidence |
| --- | --- | --- |
| Security | Not applicable: presentation only, no data or auth paths touched. | - |
| Privacy | Not applicable: the landing page renders no patient data. | - |
| Accessibility | Primary CTA >= 4.5:1; hero text >= 4.5:1 over the flat overlay. | Contrast computed in spec Problem section. |
| Performance | No new assets, no new fonts; removing gradients and 38 shadows reduces paint cost. | `npm run build` output. |
| Observability | Not applicable: no runtime behaviour changes. | - |
| Rollback | Single-commit revert of 3 files. | `git revert` |

## Follow-ups

- Whole-app repaint to orange-primary (the other 53 `brand-*` files), if the
  landing direction is accepted.
- Promote the landing-scoped neutral greys to global tokens as part of that
  repaint.
- Decide whether `.primary-action` becomes orange app-wide, which would need the
  `pending` collision re-checked on every workspace surface.

## Change log

- 2026-09-27: spec approved.
- 2026-09-27: revision 3; superseded D9, added D21, changed AC3; reason: user
  asked for white button text, which required darkening the fill to keep the
  control legible, and asked for the navbar's pill container to be removed.
- 2026-09-27: revision 2; added D14-D20, changed AC2, AC4, AC5, added AC10;
  affected plans none (implemented directly at the user's instruction);
  reason: user redirected mid-implementation to an Apple visual language, white
  backgrounds with green and orange as accents only, and an image-led layout
  with CDN placeholders.
