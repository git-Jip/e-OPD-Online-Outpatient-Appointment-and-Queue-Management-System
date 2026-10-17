---
artifact: plan
schema: 1
feature: 20261012-production-data-boundary
revision: 1
status: planned
risk: high-risk
---

# Plan 1: Restrict pilot access

- Feature: `.agents/features/20261012-production-data-boundary/spec.md`
- Spec: AC3
- Implements decisions: D1, D4
- Spec revision: 1
- Depends on: none
- Status: planned
- Estimate: about 250-350 lines of code and tests; split point: finish the server guard before client presentation if the diff approaches 400 lines.

## Goal

Add a pilot-only admission gate that allows only explicitly designated disposable Clerk accounts into e-OPD. The server owns the decision. The client removes the public sign-up path in pilot mode, but client presentation is never the security boundary. Normal registration outside pilot mode, existing role rules, and personnel MFA remain intact.

## Evidence (checked in the repository)

- `server/src/services/authService.js:317-423`: Clerk sync can create a new Patient user when mode is `sign-up`.
- `server/src/controllers/authController.js:44-64`: `/auth/clerk/sync` obtains a verified Clerk session and calls that sync service.
- `server/src/middleware/auth.js:66-112`: protected API requests resolve a Clerk ID to a local user and enforce personnel MFA.
- `client/src/App.jsx:68-71`: the sign-up route is public.
- `client/src/pages/auth/SignUpPage.jsx:59-108`: a configured Clerk instance renders the sign-up widget.
- `client/src/pages/auth/LoginPage.jsx:634-638`, `client/src/pages/LandingPage.jsx:206`, and `client/src/components/navigation/PublicNavbar.jsx:209` expose sign-up links.
- `server/tests/integration/auth-flow.test.js:176-224` covers current new-Patient and unknown-sign-in behavior; it needs a pilot branch without changing the normal branch.
- `.agents/features/20261012-staging-access-reliability/plan-2-error-diagnosis.md` diagnosed sign-in only; it did not edit the auth policy or claim pilot access control.

## Phases

### Phase 0: high-risk design prerequisite

- Before code, write `design.md` in this feature folder. Map Clerk sign-up, sync, and protected-request paths; define exact Clerk-ID allowlist matching, how test accounts are enrolled before public access, how pilot mode fails closed, and how to disable the gate without changing the normal product policy. Have the design independently checked against the approved spec.

### Phase 1: server admission

- Add an explicit pilot-mode setting and a non-empty server-only allowlist of exact Clerk user IDs. Reject malformed/empty pilot configuration at startup. Do not use email, phone, display name, or role as the allowlist key, and do not expose IDs or keys in logs or client variables.
- Check the allowlist before `syncClerkUser` reads or creates a local account, and before protected middleware resolves an existing local account. Use one shared policy helper; return a stable refusal code without revealing whether a hospital record exists.
- Keep `NODE_ENV=test` legacy-auth behavior isolated. Outside pilot mode, preserve current Patient registration, role permission, and MFA behavior.

### Phase 2: client presentation and focused proof

- Add pilot-only client presentation for `/signup/*`, its direct URL, login, landing page, and public navigation. A direct route must not render the Clerk registration widget. Explain that the pilot uses assigned test accounts.
- On a disposable local database and test Clerk identities, prove one allowlisted Patient can enter, an unlisted valid Clerk session cannot create a local User through sync or access `/auth/me`, and an already-linked but removed ID is denied. Test the direct sign-up URL and visible links. Reuse recorded staging evidence for other role workflows; run only a focused staff-MFA regression affected by the middleware.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T1.1 | none | `design.md`, auth boundary | AC3 | Design maps all entry points and is reviewed before code. |
| T1.2 | T1.1 | server env, auth sync, middleware | AC3 | Allowlisted/unlisted/removed Clerk-ID tests; zero new User on denial. |
| T1.3 | T1.2 | client routes and sign-up entry points | AC3 | Direct URL and navigation checks in pilot mode; normal-mode regression. |

## Tests

- Pilot admission → focused unit/integration tests on a verified disposable local database, including a valid unlisted Clerk identity and a previously linked ID removed from the allowlist.
- Normal mode → existing `npm --prefix server run test:auth` and sign-up browser checks.
- Personnel MFA → one affected protected API regression; prior five-role staging tests remain the broader workflow evidence and are not repeated here.

## Out of scope

- Copying local or staging operational rows, documents, identity links, or delivery records.
- Fresh pilot database provisioning, integration suppression, fictional fixtures, and public deployment; later plans cover the first three, while public deployment needs its own hosting decision and approval.
- Real-clinic launch, historical transfer, role/permission/MFA policy changes, a new schema migration, and commit or push.

## Acceptance

- Spec: AC3.
- Technical: server denial is authoritative and occurs before local writes; no new dependency or Prisma migration; no Client `VITE_` secret; default non-pilot behavior preserved; `design.md` is present before code.

## Verification

- Commands: `git status --short --branch` before editing, `git diff --check`, `npm run lint`, `npm run build`, `npm run db:validate`, `npm --prefix server run test:auth` on a verified disposable database, `scripts/sync-skills.ps1 -CheckOnly`, and `scripts/sdd-doctor.ps1 -Feature 20261012-production-data-boundary -AllowProjectTemplate`. Record actual exits; do not run database-writing tests against staging or the shared local database.
- Manual: private test Clerk sessions for one allowed and one unlisted account, direct `/signup`, and one protected staff MFA check. Do not expose a public URL yet.

## Expert skills to apply

- `migration`: keep pilot and normal auth paths compatible; verify both and define rollback.
- `surgical-patch`: place the gate at the shared server boundary and avoid changing role/MFA policy.

## Risks and stop points

- Provider sign-up remains open after app gating: do not claim a public pilot is safe until its Clerk instance is also checked for restricted enrollment.
- Any unlisted identity creates a local User or reaches a protected API: stop and treat as an access defect.
- A test needs existing staging data or identities: stop and prepare a distinct disposable fixture instead.
