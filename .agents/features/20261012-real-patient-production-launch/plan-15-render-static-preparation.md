---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 15: prepare a closed Render Static Site

- Feature: `spec.md`, approved revision 6; D7, AC13–AC15.
- Depends on: reviewed Plan 13 client release gates and the API deployed behind Maintenance Mode.
- Status: plan-approved by the user on 2026-10-16; local code only. No hosted deployment is approved by this plan.
- Estimate: about 130 lines of code and focused tests.

## Goal

Add a Render Static Site definition that publishes only a holding page by default. A separate release setting builds the existing React app only after its production API URL, live Clerk publishable key, and application MFA flag pass the current Vite checks. Keep the API in Maintenance Mode. No site is created or made public in this plan.

## Evidence (checked in the repository)

- `render.yaml:1-14`: the current Blueprint defines only the paid API, with automatic deploys off and Maintenance Mode on.
- `client/vite.config.js:9-45`: the production client build already requires `EOPD_RELEASE_TARGET=production`, `VITE_APPLICATION_MFA_RELEASE=enabled`, the exact HTTPS Render API URL, and a live Clerk publishable key.
- `client/src/main.jsx:3-24`: the client uses `BrowserRouter`; direct visits to nested routes require an SPA rewrite.
- `client/package.json:8`: `npm run build` invokes Vite. A local production-equivalent build using synthetic live-shaped values passed on 2026-10-16; it emitted only the existing large-chunk warning.
- `client/vercel.json:1`: the old hosting file contains a Vercel-only SPA rewrite. It will not configure Render.
- Render's [Static Sites](https://render.com/docs/static-sites) and [rewrite](https://render.com/docs/redirects-rewrites) documentation confirm a free static site and `/*` → `/index.html` routing. Its [Maintenance Mode](https://render.com/docs/maintenance-mode) applies to paid web services, not static sites, so the first static artifact must be closed by construction.

## Phases

### Phase 1: closed default artifact

- Add a small `client/scripts/render-build.mjs` that resolves its output directory to this client's `dist` and clears only that directory before either mode. If `EOPD_STATIC_RELEASE` is absent or disabled, write a minimal holding `index.html` with no Clerk, API, registration, or app bundle. Reject unknown values rather than treating them as enabled.
- When `EOPD_STATIC_RELEASE=enabled`, run the existing `npm run build` with `EOPD_RELEASE_TARGET=production`; do not bypass Vite's URL, Clerk-key, or MFA checks. Do not generate runtime secrets or use server credentials in the client.

### Phase 2: Render definition and verification

- Add a `runtime: static` service to `render.yaml`, rooted at `client`, named `e-opd-production-web`, with the closed build command, `staticPublishPath: dist`, automatic deploys off, and an SPA rewrite from `/*` to `/index.html`. Set `EOPD_STATIC_RELEASE=disabled` initially. Do not require the live Clerk publishable key or API URL to create the closed site; configure those public build variables in Render only when preparing the later activation. Server secrets never enter the static site environment.
- Add focused tests that run the closed build and prove no application JS, Clerk, registration, or stale previous `dist` assets are published. Run an enabled production-equivalent build with a synthetic live-shaped key and assert that the existing Vite guards still reject missing MFA or test Clerk values.
- Add a short design note describing the closed-site default, the separate activation gate, and the fact that site creation/activation are later hosted operations.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T15.1 | reviewed Plan 13 | client build helper | AC14–AC15 prerequisite: no registration or secret-bearing bundle before release | closed-output test and invalid-state test |
| T15.2 | T15.1 | `render.yaml`, design note | D7, AC13 prerequisite: Render static host, correct SPA route, no automatic public app | Blueprint diff review and config check |
| T15.3 | T15.1–T15.2 | focused verification | AC13–AC15 prerequisite | synthetic production build, negative Vite checks, lint/build/diff check |

## Out of scope

- No local/staging data, files, or identities move to production. No Vercel deployment or promotion of the defense preview.
- No hosted site creation, DNS change, Clerk setting, live secret entry, public registration, payment, SMS, or API Maintenance Mode change. These require separately checked rollout and cutover steps.
- No changes to the five role workflows, existing application MFA behavior, payment or SMS events, or production database.

## Acceptance

- With no release setting, the Render static build outputs only a safe holding page even if an old local `dist` contains app assets.
- With release enabled and synthetic valid production values, the existing React build passes. Missing/invalid MFA flag, test Clerk key, or wrong API host fails closed.
- `render.yaml` defines a static site with SPA rewrite and disabled automatic deploys; the paid API's existing settings are unchanged.
- No production key, database URL, or secret value appears in code, build output, or the diff.

## Verification

- Commands: focused Node tests, `npm run lint`, `npm run build`, `npm run db:validate`, `git diff --check`.
- Manual: inspect the generated closed `dist` and the Render Blueprint diff. Do not sync the Blueprint or trigger a hosted deployment in this plan.
- Independent reviewer checks the real diff before a separate hosted site-creation decision.

## Expert skills to apply

- `surgical-patch`: preserve the current production Vite guard and API Blueprint while adding the smallest closed static-site path.

## Risks and stop points

- A static site is public after deployment and lacks paid web-service Maintenance Mode. If the holding artifact can expose application assets or registration, stop before any hosted creation.
- Blueprint sync can deploy even with automatic Git deploys off, as the earlier API rollout showed. Keep this plan local; the next hosted plan must explicitly control the initial sync and prove the holding page first.
- Changing the Clerk key or client origin can break login. Do not activate the full client until production Clerk settings and controlled five-role tests are scheduled.
