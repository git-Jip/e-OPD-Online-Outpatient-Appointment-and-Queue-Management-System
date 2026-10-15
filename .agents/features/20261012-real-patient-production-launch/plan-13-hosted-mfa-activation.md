---
artifact: plan
schema: 1
feature: 20261012-real-patient-production-launch
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 13: hosted application MFA activation gates

- Feature: `.agents/features/20261012-real-patient-production-launch/spec.md`
- Implements decisions: D4, D11, D12
- Spec revision: 5
- Depends on: independently passed Plans 10–12 and five-role local review
- Status: plan-approved by user, 2026-10-16; local code only
- Estimate: about 200 lines of code and focused tests

## Goal

Make the reviewed e-OPD authenticator path the only valid production MFA mode. Production startup and frontend builds must fail closed until their release flags and a distinct authenticator encryption key are configured. This plan changes local code only; a later, separately checked rollout applies migrations and secrets before any hosted activation.

## Evidence (checked in the repository)

- `server/src/routes/authRoutes.js:66-75`: every hosted `/auth/mfa/*` request currently gets 503; the only exception is a loopback test probe.
- `server/src/middleware/auth.js:37-48`: the server authorization boundary already switches to application MFA when `EOPD_APPLICATION_MFA_RELEASE=enabled`.
- `server/scripts/assert-production.js:26-28`: production startup currently rejects the application MFA flag and excludes the local probe.
- `server/src/security/applicationMfaCrypto.js:16-27`: factor encryption needs a 64-hex-character `MFA_ENCRYPTION_KEY` distinct from JWT and backup keys, but startup does not check it.
- `client/vite.config.js:15-18`: hosted builds reject application MFA even when the API is ready.
- `client/src/config/applicationMfa.js:1-3`: the client flow is selected by `VITE_APPLICATION_MFA_RELEASE`.
- `render.yaml:12-17`: the paid production service runs a startup assertion and remains in maintenance mode.
- `server/tests/unit/application-mfa-release-gate.test.js:14-89` and `server/tests/unit/production-hosting-env.test.js:45-77`: current tests assert the closed gates.
- `review-12-app-mfa-five-role.md:62-93`: the separate security review passed the local five-role implementation but explicitly did not approve hosted activation.

## Phases

### Phase 1: release contract

- Add a short activation contract to this feature's `design.md`: the production server and client both require their application MFA flags; a disabled or mismatched build cannot serve public traffic. Record a closed-traffic rollback that does not silently downgrade a patient's enrolled MFA.
- Do not change the Prisma schema. The two existing MFA migrations must be verified as applied to the production target before deployment; this plan does not apply them.

### Phase 2: narrow code gates

- In `assert-production.js`, require `EOPD_APPLICATION_MFA_RELEASE=enabled` and a valid, distinct `MFA_ENCRYPTION_KEY`. Continue rejecting the loopback probe and never print secret values.
- In `authRoutes.js`, allow production MFA routes only when the application release flag is enabled. Keep the existing local loopback probe restricted to nonproduction. All open routes must still pass through Clerk identity authentication and existing attempt limits.
- In `client/vite.config.js`, require `VITE_APPLICATION_MFA_RELEASE=enabled` for the production build target, while preserving the existing URL and live Clerk-key checks. Do not enable the defense preview.
- Add the server flag and a non-synchronized secret placeholder to `render.yaml`. Do not put a key value in code or a `VITE_` variable.

### Phase 3: regression and handoff

- Update focused gate tests to prove missing/invalid flags and keys fail, valid production configuration passes, invalid bearer tokens reach Clerk denial rather than a 503 route closure, and local probes never open in production.
- Run focused tests, `npm run lint`, `npm run build`, `npm run db:validate`, and `git diff --check`. Request an independent review of the real diff before any deployment.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T13.1 | reviewed Plans 10–12 | design and release contract | AC14, AC21 prerequisite | documented closed-traffic rollback and migration stop point |
| T13.2 | T13.1 | API route and startup gates | AC8, AC14, AC16 prerequisite | route/production-env unit tests, invalid-token check |
| T13.3 | T13.2 | client build and Render template | AC8, AC14 prerequisite | positive/negative hosted build tests and secret-placement review |
| T13.4 | T13.1–T13.3 | focused regression | AC21 prerequisite | checks listed above and independent review |

Plans 11–12 retain ownership of the MFA behavior criteria AC16–AC22. This plan only activates and validates their hosted release boundary.

## Out of scope

- No local or staging rows, files, or identities are copied into production; `isDemo=false` is not proof of genuine data.
- No automatic record linking, Supabase Auth migration, extra clinical workflows, or additional payment/SMS events.
- No hosted migration, production database write, secret entry, deployment, public traffic, live payment, or live SMS in this code slice.
- No defense preview promotion or `*.vercel.app` launch.

## Acceptance

- Production API startup fails before serving requests unless application MFA and a valid distinct encryption key are configured; the local probe remains forbidden.
- Production frontend build fails unless application MFA, the approved API URL, and the live Clerk publishable key are configured.
- With valid local production-equivalent configuration, MFA routes continue to require a valid Clerk identity and the reviewed server authorization gate remains in place.
- Existing behavior for the five roles, patient opt-in, recovery, session revocation, and sensitive actions is unchanged except for the hosted release gate.
- No database schema change is needed: Plans 10–11 already added the MFA models and migrations; production application of those migrations is a separate rollout prerequisite.

## Verification

- Commands: focused Node unit tests, `npm run lint`, `npm run build`, `npm run db:validate`, `git diff --check`.
- Manual before deployment: verify the production target's two MFA migration entries and tables read-only, set the distinct server secret and both flags, confirm Clerk Hobby methods, test all five roles in a controlled hosted session, then obtain a separate launch decision. Keep traffic closed if any check fails.

## Expert skills to apply

- No repository expert skill matches this release-gate code. The implementer should use a narrow security patch with negative tests and an independent review.

## Risks and stop points

- Missing production MFA schema or key → do not deploy or open traffic.
- Server/client flag mismatch → fail the release, do not fall back to Clerk Hobby's unavailable native MFA.
- A production user has already enrolled MFA → close traffic before rollback; never disable the gate for that user.
