---
artifact: plan
schema: 1
feature: 20261016-offline-operation
revision: 2
status: plan-approved
risk: high-risk
---

# Plan 3: Let the app run offline, and cache the patient's own reads

> **Revision 2, 2026-10-16.** The gate move now has to serve personnel
> workspaces as well as the patient portal, so phases 1-2 gained a scope note.
> The read cache did **not** grow: PD16 forbids caching the patient directory on
> a staff device and PD13 forbids holding clinical text, so the four cached
> endpoints stay patient-only and PAC31 makes that a criterion rather than a
> convention. PAC14, PAC15, PAC18-PAC20 are unchanged.

- Feature: `.agents/features/20261016-offline-operation/spec.md` — **DOES NOT EXIST YET**
- Design: `.agents/features/20261016-offline-operation/design.md` — **REQUIRED, NOT WRITTEN**
- Implements decisions: PD5, PD6 (provisional)
- Spec revision: none
- Depends on: plan 2 shipped (the outbox must exist before the app is allowed
  to stay on screen offline, or an offline action simply fails).
- Status: plan-approved (user, 2026-10-17) - see "Blocked by": approval does NOT clear gate 2, the missing spec
- Estimate: about 350 lines of diff; split point: after phase 2, deferring the
  runtime cache (phases 3-4) to a second reviewable part

## Blocked by

Gate 2 in plan 1 — no spec — plus plans 1 and 2.

**Gate 1 was cleared on 2026-10-17, and it resolved this plan's biggest
question in its favour but narrowly.** The amended
`docs/proposed-project.md:83` now permits a signed-in patient to read "their own
profile, appointments, queue position and document requests from a short-lived
cache stamped with the time it was retrieved" — which is exactly the four
endpoints in phase 3 — and states that "the patient directory, diagnoses,
payments, documents, reports, backups, account data, and every personnel and
administrator surface are never cached, and the cache is cleared when a session
ends."

So phases 3, 4 and 6 are now in scope as written, and PAC18, PAC19 and PAC31
are no longer the planner's assumptions but the scope document's own words. The
risk note below about the user amending only the write half is therefore
resolved: both halves were amended. What has **not** changed is that a fifth
cached endpoint, or any personnel read, would now contradict the scope document
directly.

## Provisional contract

The PD table in [plan 1](plan-1-replay-idempotency-server.md) is the contract.
This plan implements:

- **PD5** — offline reads are the signed-in patient's own data only, with a
  visible staleness stamp.
- **PD6** — a cold start while offline stays on the offline screen. Offline
  continues a session established online; it does not create one.

### Provisional acceptance criteria owned by this plan

- PAC14: WHILE the device is offline and a session was already established online, THE SYSTEM SHALL keep the patient's workspace on screen instead of replacing it with the offline screen.
- PAC15: IF the application is started while offline, or no session has been established, THEN THE SYSTEM SHALL show the offline screen and SHALL NOT attempt to authenticate.
- PAC18: THE SYSTEM SHALL cache only the signed-in patient's own read endpoints, and SHALL NOT cache any payment, document, report, backup, or personnel endpoint.
- PAC19: WHEN a session ends, or a different account signs in, THE SYSTEM SHALL delete the cached read data before the new session can read it.
- PAC20: IF a cached response is older than its retention window, THEN THE SYSTEM SHALL discard it rather than show it.
- PAC31: THE SYSTEM SHALL NOT cache any response containing the patient directory, a diagnosis, or any OPD staff, secretary, doctor or administrator read, on any device.

## Goal

Going offline stops replacing the whole application with a full-screen notice.
A patient who was already signed in keeps their appointment list and queue
position on screen, stamped with when it was retrieved, and can queue the
allowlisted actions from plan 2. A cold start while offline still shows the
offline screen, because the session cannot be established without the network.
Cached reads are wiped when the session ends.

## Evidence (checked in the repository)

- `client/src/main.jsx:16-22`: `ConnectivityGate` wraps `OptionalClerkProvider`
  → `AuthProvider` → `App`. **Going offline today unmounts Clerk and the auth
  context entirely.** This is the single structural change this plan must make:
  the gate has to move inside the providers, or nothing can render offline.
- `client/src/components/common/PwaExperience.jsx:77-93`: `ConnectivityGate`
  holds `isOnline` from `navigator.onLine`, listens to the `online` and
  `offline` window events, and returns `isOnline ? children : <OfflineScreen />`.
- `client/src/components/common/PwaExperience.jsx:12-37`: `OfflineScreen` and
  its `retryConnection`, which fetches a **relative** `/api/health` with
  `cache: "no-store"` and a 5 s timeout, then reloads on success.
- `client/src/contexts/AuthContext.jsx:33`: `let sessionSyncCache = null` is a
  **module-level, in-memory** promise deduper. It does not survive a reload.
- `client/src/contexts/AuthContext.jsx:63` and `:111`: the only `localStorage`
  use is `removeItem(retiredTokenKey)`. Nothing about the signed-in user is
  persisted. Together with the line above, this is the evidence for PD6: a cold
  offline start has no user and cannot get one.
- `client/src/contexts/AuthContext.jsx:118-127`: `synchronizeSession` awaits
  `getToken()` and then `syncClerkSession(...)`, a network call.
- `client/src/services/authService.js:3-14` and `:16-19`:
  `POST /auth/clerk/sync` and `GET /auth/me`. Both are network. Neither can be
  served from cache without caching account data.
- `client/vite.config.js:65-73`: the whole workbox config —
  `cleanupOutdatedCaches`, `globPatterns: ["**/*.{js,css,html,webp}"]`,
  `navigateFallback: "index.html"`, and a `navigateFallbackDenylist` for
  `/api` and `/socket.io`. **There is no `runtimeCaching` key anywhere in the
  client** (verified by grep), so today no API response is cached at all.
- `client/vite.config.js:23`: `registerType: "prompt"`.
- `client/vite.config.js:10-16`: the dev server proxies `/api` and `/socket.io`
  to `127.0.0.1:4000`, while `client/src/services/api.js:13` uses
  `VITE_API_URL ?? "http://localhost:4000/api"`. So the API may be
  **cross-origin** depending on the environment, which decides the shape of any
  `urlPattern` and whether an opaque response could be cached.
- `client/vite.config.js` has **no `devOptions`**, so `vite-plugin-pwa` registers
  no service worker in dev mode. `playwright.config.js:14-27` starts the **dev**
  servers. Therefore the current e2e setup **cannot exercise the service
  worker** at all. Phase 5 addresses this.
- `client/vite.config.js:82-84`: a `preview` server on port 4173, which does
  serve the built output and its service worker.

## Phases

### Phase 1: a connectivity context instead of a wrapper

- Rework `ConnectivityGate` in
  `client/src/components/common/PwaExperience.jsx` into two pieces:
  - `ConnectivityProvider` — owns the `navigator.onLine` state and the two
    window listeners (keep the existing logic from `:78-92` unchanged), and
    exposes `{ isOnline, wasEverOnline }` through context.
  - `useConnectivity()` — the hook pages and plan 4's banner consume.
- `wasEverOnline` is set once a session has been established. It is the PD6
  discriminator and lives in memory only, so a reload resets it — which is the
  intended behaviour, not a bug.

### Phase 2: move the gate inside the providers

- In `client/src/main.jsx`, change the nesting so the providers are outermost:
  `ConnectivityProvider` → `OptionalClerkProvider` → `AuthProvider` →
  `OfflineBoundary` → `App`.
- New `OfflineBoundary` (same file as the provider, or beside it): renders
  `OfflineScreen` only when `!isOnline && !wasEverOnline` — a cold offline
  start (PAC15). Otherwise it renders children, so an established session keeps
  working offline (PAC14).
- **Revision 2 scope note.** Because the gate sits at the application root, this
  one change lets *every* workspace render offline — patient, OPD staff,
  secretary and doctor. That is intended: plans 5, 8 and 9 all need their pages
  to stay on screen. It also means a regression here breaks all four roles at
  once, online included, so the regression suites in "Risks" are not optional.
- Pages that cannot work offline must say so themselves. The boundary makes the
  shell available; it does not make a page functional. A personnel page with no
  cached data (PAC31 means *all* of them) must render its own offline state
  rather than an empty table or a spinner — plans 8 and 10 own those states for
  the pages they touch, and any personnel page not covered by those plans keeps
  showing its normal error path.
- `OfflineScreen` itself is unchanged, including its `/api/health` retry.
- Check what `OptionalClerkProvider` does with no network before trusting this:
  if Clerk's `isLoaded` never settles offline, `AuthProvider` must treat a
  never-loaded Clerk as "no session" and `OfflineBoundary` must still show the
  offline screen. **Read it first**; if it blocks rendering, stop and report
  rather than working around it.

### Phase 3: a narrow runtime cache

- Add a `runtimeCaching` array to the workbox block at
  `client/vite.config.js:65-73`. Exactly four entries, all `NetworkFirst`, all
  into one `cacheName: "eopd-patient-reads"`:
  - `GET /patient/profile`
  - `GET /patient/appointments`
  - `GET /patient/queue`
  - `GET /patient/medical-requests`
- Each entry: `networkTimeoutSeconds: 5`,
  `cacheableResponse: { statuses: [200] }`,
  `expiration: { maxEntries: 8, maxAgeSeconds: 60 * 60 * 24 }` (PAC20).
- The `urlPattern` must match the real API origin. Because `api.js:13` may be
  cross-origin, write the pattern against `VITE_API_URL`'s path and assert in
  the test that a cross-origin opaque response is **not** cached.
- Cache **nothing else**. Explicitly not `/patient/payments`, not
  `/patient/medical-requests/:id/document`, not `/patient/record-claims`, not
  `/auth/me`, not `/auth/clerk/sync`, not any `/staff`, `/doctor-module`,
  `/admin` or report route. (PAC18, PAC31)
- Two exclusions carry their own reasons and must be called out in the code
  comment beside the config, because a later reader will be tempted by both:
  - `GET /staff/patients` (the directory search) stays uncached under PD16. A
    counter device holding the hospital's patient directory offline is the
    largest privacy expansion available in this feature, and offline duplicate
    detection is explicitly *not* how plan 5 solves duplicates.
  - Nothing containing a diagnosis is cached, under PD13. A diagnosis exists on
    a device only while it is queued for sending, never for reading.

### Phase 4: wipe the cache when the session ends

- **This is a privacy requirement, not a nicety.** A service-worker cache is
  scoped to the origin, not to a user. On a shared phone, patient A's cached
  appointments would otherwise be served to patient B while offline.
- Add `clearPatientReadCache()` to a small
  `client/src/utils/offlineCache.js`: `await caches.delete("eopd-patient-reads")`,
  guarded in try/catch, a no-op where `caches` is unavailable.
- Call it from `AuthContext`'s `logout()` and from the `sessionExpiredEvent`
  handler, and whenever the established Clerk `userId` changes from one
  non-null value to a different one. (PAC19)
- Also call it before the first authenticated read of a new session, so a
  cache left behind by a crash cannot be read by the next account.

### Phase 5: make the service worker testable

- The current e2e setup cannot see the service worker (evidence above). Pick
  one, and record which in the implementation report:
  - **Recommended:** add a second Playwright project that runs
    `npm --prefix client run build` then `npm --prefix client run preview --
    --host 127.0.0.1 --port 4173`, with `baseURL` 4173, and put the
    service-worker specs there. Leaves dev ergonomics alone.
  - Alternative: add `devOptions: { enabled: true, type: "module" }` to
    `VitePWA`. Simpler, but it turns a service worker on for everyone's `npm
    run dev`, which changes day-to-day reloading behaviour.
- Do not change `fullyParallel` or the existing webServer entries.

### Phase 6: staleness stamps

- `client/src/utils/offlineCache.js` also gets `readCachedAt(request)`:
  open `caches.open("eopd-patient-reads")`, `match(request)`, and read the
  response's `date` header. Returns a `Date` or `null`.
- Expose it through the connectivity context so plan 4 can render "Last
  updated 09:14" without each page re-opening the cache. This plan provides the
  capability only; **plan 4 owns PAC17**, the criterion that a stamp is shown.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T3.1 | plan 2 | `PwaExperience.jsx` provider + hook | PAC14 | Playwright offline spec |
| T3.2 | T3.1 | `client/src/main.jsx` nesting, `OfflineBoundary` | PAC14, PAC15 | Playwright: cold offline start shows the screen; established session does not |
| T3.3 | T3.2 | `client/vite.config.js` `runtimeCaching` | PAC18, PAC20 | Playwright (preview project): the four endpoints are cached, a payment endpoint is not |
| T3.4 | T3.3 | `client/src/utils/offlineCache.js`, `AuthContext.jsx` | PAC19 | Playwright: sign out offline, cache is gone |
| T3.5 | T3.3 | `playwright.config.js` second project | PAC18 | the preview project runs |
| T3.6 | T3.3 | `offlineCache.js` `readCachedAt` | none (capability for plan 4's PAC17) | unit: returns null with no cache entry |

## Tests

- Cold start offline → offline screen, and **no** request to `/auth/clerk/sync`
  → Playwright
- Established session, then offline → the workspace stays, the banner appears →
  Playwright
- Offline read of the four cached endpoints → data renders with a stamp →
  Playwright (preview project)
- `GET /patient/payments` offline → **fails**, nothing cached → Playwright
- Sign out while offline → `eopd-patient-reads` is deleted → Playwright
- A cached entry older than 24 h → discarded → unit-testable only through the
  workbox expiration config; assert the config instead and say so
- Not automatable, check by hand: sign in as patient A, go offline, sign out,
  sign in as patient B offline (which PD6 forbids anyway) — confirm no A data
  is visible at any point

## Out of scope

- Everything excluded in plan 1's table.
- Offline **authentication** or persisting the signed-in user to storage. PD6.
  Caching `/auth/me` would make the account itself readable offline, which is
  both a scope-document violation and a shared-device risk.
- Caching anything for Doctor, Doctor Secretary, OPD Staff or Administrator.
- Socket.IO behaviour offline. `navigateFallbackDenylist` already excludes
  `/socket.io`; reconnection is the client library's own concern.
- Document downloads, reports, and backups.
- Changing `client/src/styles.css`. The banner's tokens come from the existing
  `@theme` block; plan 4 owns the presentation.

## Acceptance

- Spec: PAC14, PAC15, PAC18, PAC19, PAC20, PAC31.
- Technical: exactly four `runtimeCaching` entries; no new dependency; the
  cache is deleted on logout, on session expiry, and on account change;
  `styles.css` untouched; the existing `OfflineScreen` markup unchanged; the
  dev experience unchanged if the preview-project option is taken.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run test:e2e` (both
  projects). `npm run db:validate` and `npm run test` are unaffected by this
  plan — say so rather than claiming they prove anything about it.
- Manual: in a real browser, sign in, switch the network off at the OS level
  (not just devtools), confirm the workspace stays with a stamp, reload and
  confirm the offline screen, go online and confirm recovery.

## Expert skills to apply

- none. Only workflow `sdd-*` skills exist in `.agents/skills/`.

## Risks and stop points

- **RESOLVED 2026-10-17.** This bullet used to warn that
  `proposed-project.md:83` forbade phases 3, 4 and 6 and that the user might
  amend only the write half of the sentence. Both halves were amended, and the
  four cached endpoints are now named in the scope document. The risk that
  remains is the opposite one: **a fifth cached endpoint, or any personnel
  read, would now contradict the scope document directly.** Keep the
  `runtimeCaching` array at exactly four entries and stop if a reviewer asks
  for more.
- **Shared-device data leak.** Phase 4 is load-bearing. If it cannot be made to
  work reliably — for example if `caches.delete` cannot be guaranteed before
  the next read — then do not ship phase 3 at all. Stop and report; an
  unwiped cache on a shared phone is worse than no offline reads.
- **Moving the gate in `main.jsx` touches the application's root composition.**
  Everything renders through it. A mistake here is a white screen for every
  user, online included. The `auth-smoke` and `landing-layout` e2e suites are
  the regression net and must pass unedited.
- **`OptionalClerkProvider` offline behaviour is unverified.** If Clerk's
  `isLoaded` never settles without a network, phase 2 needs a timeout and PD6
  needs restating. Read the component before writing phase 2.
- **Three features already own nearby surfaces.**
  `20261002-assisted-patient-account-setup` and
  `20261002-patient-directory-archive` are mid-flight. This plan touches
  `main.jsx`, `PwaExperience.jsx`, `vite.config.js` and `AuthContext.jsx`;
  check `git status` before editing and stop if any of them has changes from
  another feature.
- Three failed review rounds: stop and ask the user.
