---
artifact: plan
schema: 1
feature: 20260929-landing-portal-entrance
revision: 2
status: plan-approved
risk: standard
---

# Plan 6: The real logo in the public header

- Feature: `.agents/features/20260929-landing-portal-entrance/spec.md`
- Implements decisions: D3, D10 (public-header phase)
- Spec revision: 2 (revalidated 2026-10-05; originally built against revision 1)
- Depends on: plan 5
- Status: plan-approved
- Approved by: user, 2026-10-05
- Reapproved against spec revision 2: user, 2026-10-05 (plans 1-7)
- Estimate: about 60 lines of diff.

## Revision 2 revalidation

This plan records the intermediate U8 version of the public header. U10 in
plan 7 later shrank the logo and header and removed the adjacent `e-OPD`
label. Spec revision 2 now explicitly permits both the public-header change
and the named app-chrome logo replacements under D10/AC8. The phase-local
exclusion of auth, dashboard and PWA below does not exclude plan 7's work.
Plan 7 owns the final AC8 scope audit; this plan supplies its public-header
implementation evidence. The original U8 measurements remain historical.

## Why this plan exists

The public header shows `BrandMark`, a hand-traced SVG of the hospital's orange
cross alone. The hospital's actual logo is a horizontal lockup -- cross, a
three-line wordmark, and a green swoosh -- so the header has been showing a
redrawn fragment of the brand, not the brand. The user asked for the real logo.

**The header could not fit it.** Measured: `--eopd-header-h` is 68px on mobile
and 78px at `lg`, leaving 44px for the mark. The lockup's ink is 1209x578
(2.09:1), so at 44px tall each wordmark line renders at about **6.6px**. Rendered
side by side for the user, that option read as a rendering fault rather than a
logo.

The user chose to grow the header so the real logo fits legibly, explicitly
relaxing U1 ("no `styles.css` change") for this plan.

## Choice the user settled before planning

| # | Decision |
| --- | --- |
| U8 | **Grow the public header so the real logo renders legibly**, accepting a `styles.css` change. Chosen over keeping the cross and adding the full logo to the footer, and over using the real artwork at an illegible 44px. |

**U8 supersedes U1 for `styles.css`'s header variables only.** Every other rule
from U1 stands: the landing page's own design is still Tailwind utilities, and
no palette, typography or component class changes.

## Evidence (checked in the repository)

- `client/src/components/common/BrandMark.jsx:18-46`: a self-contained SVG. Its
  own comment calls it "the hospital's cross"; there is no wordmark in it. It is
  **pre-existing and unmodified by this feature** (`git status` reports `A ` with
  no worktree change).
- `client/src/assets/brand/logo-full.webp`: the supplied artwork, 1254x1254,
  containing the cross, the three-line wordmark and the green swoosh.
- `client/src/components/common/HospitalLogo.jsx:18`:
  `INK = { x:24, y:361, w:1209, h:578, canvas:1254 }` -- the artwork's ink bounds,
  already solved. **Reuse this, do not re-derive the crop.**
- `client/src/components/common/HospitalLogo.jsx:20-41`: renders the crop inside
  a white card (`rounded-2xl bg-white p-5 ring-1 ring-ink/10`). The header needs
  the same crop **without** that card, so the component gains a variant rather
  than the maths being copied.
- `client/src/components/navigation/PublicNavbar.jsx:138-152`: the brand block --
  `BrandMark` plus a two-line span holding "e-OPD" and "Balayan Bayview Hospital
  and Medical Center". The second line duplicates what the real logo says, so it
  goes.
- `client/src/components/navigation/PublicNavbar.jsx:144-147`: an existing
  comment warns that this subtitle wrapping pushes the header to 92px and
  "desync[s] it from `--eopd-header-h`". Removing the subtitle removes that
  hazard.
- `client/src/styles.css:185`: `--eopd-header-h: 4.25rem` (68px, mobile).
- `client/src/styles.css:213`: `--eopd-header-h: 4.875rem` (78px) from 1024px.
- `client/src/styles.css:187`: `--eopd-header-total` = header-h + safe-top.
- `client/src/styles.css:502`: `.public-navbar-bar { min-height: var(--eopd-header-h) }`.
- `client/src/styles.css:585,614,620`: `.public-header-offset` padding-top is
  header-total + `2rem` / `3.5rem` (sm) / `4.25rem` (lg).
- `client/src/styles.css:589`: `.public-anchor-offset` scroll-margin-top.
- **Blast radius, confirmed by grep:** `--eopd-header-h` and
  `--eopd-header-total` are consumed only by `.public-navbar-bar`,
  `.public-header-offset` and `.public-anchor-offset`. Their only JSX consumers
  are `LandingPage.jsx:164,245,281,314` and `LegalPages.jsx:14`. The auth shell
  uses a separate `--eopd-auth-header-h` (`styles.css:188`) and the dashboard
  uses `--eopd-tabbar-h`. **Nothing outside the landing and legal pages moves.**
- `client/src/components/navigation/PublicNavbar.jsx:137`: bar padding is
  `py-3 lg:py-4` -- 24px of vertical padding at base, 32px at `lg`. The header
  height must equal logo height plus that padding or the min-height and the
  natural height disagree.

## Sizing

| | Logo height | Lockup width (2.09:1) | Bar padding | New `--eopd-header-h` |
| --- | --- | --- | --- | --- |
| base | `h-16` = 64px | 134px | 24px | **5.5rem (88px)** |
| lg | `h-20` = 80px | 167px | 32px | **7rem (112px)** |

Width budget, the constraint that sets the base size:

- 390px: 134 (logo) + 70 (Sign In) + 40 (menu) + 16 (gaps) = **260 of 350**.
- 320px, the stated minimum (`styles.css:501`): **260 of 280**. Fits, barely --
  which is why the base logo is `h-16` and not `h-20`.
- "e-OPD" is `hidden sm:block`: below 640px the logo alone carries the brand,
  because adding ~55px of text would overflow 320px.

## Phases

### Phase 1: A bare variant of the existing logo component

Files: `client/src/components/common/HospitalLogo.jsx`.

- Add a `plated` prop, default `true`, so every existing caller is unchanged.
- `plated={false}` renders the same `INK` crop with no card, padding or ring:
  an `inline-flex shrink-0` box the caller sizes by height, with the inner
  aspect-ratio box at `h-full`.
- Do not touch `INK`. Do not copy the crop maths into the navbar.

### Phase 2: Use it in the public header

Files: `client/src/components/navigation/PublicNavbar.jsx`.

- Replace `<BrandMark …>` with
  `<HospitalLogo plated={false} className="h-16 lg:h-20" />`.
- Delete the `BrandMark` import once unused -- lint treats an unused binding as
  an error.
- Delete the hospital-name subtitle span and the stale comment at lines 144-147
  that described it. Keep "e-OPD", `hidden sm:block`.
- `BrandMark.jsx` itself is **not** edited or deleted: `AuthLayout`,
  `DashboardLayout` and `PwaExperience` still use it, and the cross is the right
  mark for those narrow slots.

### Phase 3: Grow the header

Files: `client/src/styles.css`.

- `--eopd-header-h`: `4.25rem` -> `5.5rem` (line 185).
- `--eopd-header-h` at `min-width: 1024px`: `4.875rem` -> `7rem` (line 213).
- `.public-header-offset` base additive `2rem` -> `1.5rem` (line 585), so the
  mobile hero does not lose the 24px that plan 5 just reclaimed. Net mobile
  top padding 100px -> 112px. The `sm` and `lg` additives are unchanged.
- Nothing else in `styles.css` changes at this phase. The palette and
  typography remain unchanged; plan 7 later changes the same header values
  again. Final AC8 is checked against the named surfaces in revision 2.

### Phase 4: Lock it

Files: `tests/e2e/landing-layout.spec.js`.

- Assert the public header contains an `img` whose `src` includes `logo-full`,
  and that it is at least 56px tall -- the threshold below which the wordmark
  stops reading.
- Assert no horizontal overflow at 320px, the width the sizing budget is
  tightest at. The existing 390px overflow test stays.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | `HospitalLogo` gains `plated`; existing callers unaffected | - | landing "before you visit" still renders the plated logo |
| T2.1 | T1.1 | Header uses the real lockup; `BrandMark` import removed | - | new header-logo assertion |
| T2.2 | T2.1 | Duplicate hospital-name subtitle removed | - | visual; header height no longer wraps |
| T3.1 | T2.* | `--eopd-header-h` 68/78 -> 88/112; offset additive 2rem -> 1.5rem | AC2 regression | doors-above-fold test at 1280x720 |
| T4.1 | T3.1 | Header-logo and 320px overflow assertions | - | the tests themselves |
| T5.1 | all | Legal pages still correct under the taller header | - | manual `/terms` and `/privacy` |
| T5.2 | all | Plans 1-5 tests still pass | AC1, AC3, AC4, AC5, AC6, AC7, AC9 regression | full run |
| T5.3 | T3.1 | `styles.css` diff is exactly the three header values and nothing else at this phase | AC8 partial evidence; final owner is plan 7 | `git diff` against the plan-1 baseline, recorded verbatim in the report; plus the grep showing only the public navbar and the two offset classes consume those variables |

Claims **no new spec AC**. Plan 1 owns AC1-AC7 and AC9; plan 7 owns final
AC8. This plan supplies public-header evidence and regression checks.

## Out of scope

The original revision-1 exclusions apply at this phase, with the public-header
exception approved under D10; plan 7 implements the named app-chrome exception.
Plus:

- Changing `BrandMark.jsx`, or the auth shell, dashboard sidebar and PWA
  screens in this phase. Those surfaces still showed the cross immediately
  after plan 6; plan 7 later replaced the sign-in, sidebar and offline-screen
  marks under D10 while retaining the PWA update toast's compact mark.
- Any palette, typography or component-class change. U8 relaxes U1 only for the
  header-height variables.
- Re-cropping or redrawing the logo artwork. The user said not to change the
  logo; `INK` is reused untouched.

## Acceptance

- Technical at this phase: the public header renders `logo-full.webp` at >=
  56px; no horizontal overflow at 320, 390 or 1280;
  `.public-navbar-bar` natural height equals `--eopd-header-h` at both
  breakpoints; only `HospitalLogo.jsx`, `PublicNavbar.jsx`, `styles.css` and
  `landing-layout.spec.js` change. Plan 7 later lowers the logo-size floor.
- Spec regression: AC1-AC9 all still pass. **AC2 is the one at risk**: the
  desktop hero now starts ~34px lower.
- Under the original revision-1 wording, AC8's literal landing-only limit
  conflicted with this header-variable change. Revision 2 explicitly permits
  the public-header treatment. Plan 7 audits final AC8 against that wording.

## Verification

- `npm run lint`, `npm run build`
- `npx playwright test tests/e2e/landing-layout.spec.js tests/e2e/auth-smoke.spec.js`
- `git diff` on `styles.css` -- must show exactly three changed values
- Manual: `/`, `/terms`, `/privacy` at 320, 390 and 1280. Confirm the wordmark
  reads, the header does not wrap, and the legal pages' first heading is clear
  of the header.

## Risks and stop points

- **AC2.** The desktop header grows 34px, so the hero starts lower. Doors were
  at y=418..468 of 720 and have room, but this must be re-measured, not assumed.
  If they fall below the fold, reduce the `lg` offset additive from `4.25rem`
  before touching anything else.
- **320px is the binding constraint.** The brand block and the controls total
  about 260 of 280 available. Any growth in the logo or a visible "e-OPD" at
  that width overflows.
- **AC8 proof changes after U8.** The checksum proof used since plan 2 no
  longer applies. The implementation report records the exact three-value
  `styles.css` diff at this phase; plan 7 must audit the final diff under the
  revision-2 exception.
- **The legal pages inherit this header** and were not part of the design
  conversation. Check them.
