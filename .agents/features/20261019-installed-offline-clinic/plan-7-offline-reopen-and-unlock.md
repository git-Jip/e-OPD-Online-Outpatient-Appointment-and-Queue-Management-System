---
artifact: plan
schema: 1
feature: 20261019-installed-offline-clinic
revision: 1
status: planned
risk: high-risk
---

# Plan 7: Reopen, unlock and prepare the installed offline workspace

- Feature: `.agents/features/20261019-installed-offline-clinic/spec.md`
- Implements decisions: D1, D2, D3, D4, D5, D6, D7, D15, D16, D17, D20, D21, D22.
- Spec revision: 1
- Depends on: Plans 5-6; approved Plan 1 clock, route, inactivity, browser support and update contracts; Plan 4 active preparation/recovery APIs.
- Status: planned
- Estimate: about 780 lines of diff in two separately reviewed parts: 7A Clerk-independent bootstrap/unlock/built-preview fixture (~390), then 7B preparation/clock/update preservation (~390). Split again if either part grows; no development-server-only substitute for offline proof.

## Goal

The installed prepared app can cold reopen offline and unlock a limited local workspace without waiting for Clerk. Online personnel have a preparation entrypoint. The app locks ordinary offline access at expiry/anomaly and preserves pending work across updates. Role-specific capture controls remain disabled until their own reviewed plans.

## Evidence (checked in the repository)

- `client/src/main.jsx:16-22` currently nests Clerk/auth under the connectivity gate. `client/src/components/common/PwaExperience.jsx:78-95` shows only the offline screen on `navigator.onLine === false`.
- `client/src/contexts/AuthContext.jsx:108-109`, `:203-218` requires live user synchronization; `client/src/routes/ProtectedRoute.jsx:21-30` redirects absent/blocked users. Leave these normal online guarantees intact.
- `client/src/App.jsx:108-145` already separates doctor, secretary and staff protected routes. A new online preparation route can reuse these role limits without adding Patient/Admin offline access.
- `client/src/layouts/DashboardLayout.jsx:967`, `:999-1021` provides the authenticated header; add only a small personnel preparation link/component, with no unrelated layout refactor.
- `client/src/components/common/PwaExperience.jsx:159-165` immediately applies an available update when requested. Pending encrypted stores must survive and unsupported vault readers must not be replaced silently.
- `client/vite.config.js:67`, `:105-115` uses prompted shell updates and navigation fallback. `playwright.config.js:22` starts a dev server; a separate built-preview harness is needed to test service workers.

## Phases

### Part 7A: Dedicated local boot and unlock

- New `client/src/offline/OfflineBootstrap.jsx`, `OfflineUnlockPage.jsx` and `OfflineWorkspace.jsx` select the explicit local `/offline` route before mounting the Clerk-dependent subtree in existing `main.jsx`; `/offline/prepare` remains online protected. The local branch reads only public envelope metadata until successful unlock. Opening the route grants no permission. No persisted/fake `AuthContext.user`, bearer token or ordinary dashboard session.
- Make the local entrypoint reachable from the connection-required screen even when API/Clerk initialization is unavailable. Browser online events are hints, not proof of API availability; keep an explicit open-offline-workspace action. Live routes retain existing protected auth/MFA behavior.
- Unlock verifies the signed grant with Plan 4's verifier and the exact installation/user/vault binding, then unwraps through Plan 6. Wrong passphrase, malformed/altered/expired grant, unsupported format or other account exposes no clinic data. Give useful generic unlock errors without leaking patient data or treating local retry delay as brute-force proof.
- The preceding expiry refusal applies to normal offline workspace/capture. Add a separate online drain-only entry: after fresh same-user online Clerk/MFA verification, unlock pending work using the known phrase or Plan 4 recovery even when the old grant expired. Treat that grant only as capture provenance; keep new capture and expired prepared-roster reads disabled. Wrong account or invalid provenance never becomes a general bypass.
- Provide the mount seam for NEW `client/src/offline/OfflineOnlineSyncBridge.jsx`, implemented in Plan 9. Load Clerk/online auth lazily only after a successful API probe or Sign in to sync, without unmounting/replacing the preserved local vault. Validate the real returned user matches the vault owner; never populate online auth from a signed local grant. Cold disconnected opening does not initialize this bridge.
- Render only granted role panels and selected snapshot sections, persistent local/stale status and prepared/expiry times. Use text and glyphs, keyboard/focus handling and 320px layouts. The secretary's local queue will be implemented in Plan 11; staff/doctor/cash controls arrive in Plans 10/12/14.
- New `playwright.offline.config.js` builds and serves the client in preview with service workers enabled, isolated device profiles and synthetic preparation fixtures. The offline reopen test reuses the same persisted synthetic profile across page/app relaunch; a new empty browser context is not the prepared device. Any API-backed fixture verifies a narrowly generated disposable database name and loopback PostgreSQL before migration/cleanup, never copies source accounts/clinic data, and refuses stray reused servers/ports. Mock/fixture identity code stays test-only and cannot compile into a production auth bypass. Do not call external providers. Reuse the harness for later qualification; offline fixture proof is distinct from real online MFA.

### Part 7B: Preparation, time and update behavior

- New `client/src/offline/OfflinePreparationPage.jsx` at `/offline/prepare` inside an existing-personnel protected route in `App.jsx`; add a compact header link in `DashboardLayout.jsx`. Prepare flow explains independent devices, selected scope, local passphrase/recovery and expiry before invoking Plans 4-6.
- Display progress for online auth/scope/claim, bounded snapshot, crypto/storage readiness, escrow acknowledgement, activation and final local grant commit. Ready for offline appears only after all steps succeed. Failed refresh preserves pending work and identifies its failed prerequisite; no empty-vault reset or silent patient-list truncation. Fail-closed release gates keep new capture disabled until reviewed workflow/qualification gates pass; opening a local route never bypasses them.
- New `client/src/offline/offlineClock.js` implements reviewed server-anchor/monotonic elapsed checks while running and persisted last-observed high-water checks across reopen. Recheck on unlock, resume, before every capture and at expiry; detected rollback/implausible drift locks normal access and requests online verification. No attempt to promise tamper-proof time or infer reliable creation time after cold restart.
- Retain device-asserted capture timestamps separately from trusted server issue/receipt/application times. Expiry/anomaly stops new capture and locks ordinary offline reads; preserve encrypted pending work for same-account online recovery/sync. A signed grant is not proof an operation happened before expiry.
- Extend the existing PWA update prompt through a narrow new coordinator/lock helper. Check pending work/reader compatibility, finish local transactions, seal keys, then reload. Keep old grant verification/vault readers while old work can sync. Unsupported/corrupt/blocked schema offers recovery guidance and never deletes/recreates a vault.
- Preserve access to unlock/recovery and safe sync draining when new capture is feature-disabled. Foreground automatic sync itself belongs to Plan 9; this plan neither drains while closed nor shows a received capture as Synced.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T7.1 | Plans 5-6 | Existing main/PWA gate; new bootstrap/unlock/workspace; built-preview harness | AC18 | New `tests/e2e/offline-unlock.spec.js`: prepare fixture, close/relaunch with the same persisted synthetic profile, block all requests, reopen deep link with Clerk unavailable |
| T7.2 | T7.1 | Unlock grant/key checks and granted-role views | AC19 | Unlock suite: correct/incorrect phrase, foreign user/device, unsupported grant and denied role/action; no clinic plaintext before success |
| T7.3 | T7.1, T7.2 | New `offlineClock.js`; preparation UI and shared capture guard | AC20 | New `tests/unit/offline-clock.test.js` and unlock suite: clinic boundary/12h, rollback, suspend/resume and capture-after-expiry preserve pending work |
| T7.4 | T7.1, T7.3 | Existing PWA prompt; new update/compatibility coordinator | AC21 | Unlock/vault suites: old/new reader, interrupted upgrade/update, pending registration/diagnosis/cash fixtures retained; no empty replacement |

## Tests

- Built-preview cold load with all outgoing network blocked, unavailable Clerk and service-worker-controlled navigation; assert unlock is operable independently of a network session.
- Preparation progress/failure states, wrong-account/ciphertext isolation, expiry before/after restart, clock changes and safe updates with pending fixture counts.
- Prove an expired grant refuses offline capture but the exact user can freshly authenticate online, unlock only pending work and drain it without clearing the vault or renewing the grant. Plan 9 adds the real lazy online-auth bridge integration test.
- Existing online login/MFA/personnel role gates still redirect or deny as before; Patient/Admin never receive operational offline entrypoints. Claim conflict is a preparation failure, not a broad online freeze.
- Physical installation/reopen behavior varies by browser; record supported-device installation results in final qualification instead of generalizing one desktop preview result.

## Out of scope

- O1: native packaging, LAN sharing, cross-device networking and closed-app sync guarantees.
- O2: Patient or Administrator operational offline work.
- O3: secretary first-time patient creation or queueing unsynced staff registrations.
- O4: offline gateways/non-cash/refunds/full discounts, linking/invitations, MFA changes, documents, SMS, reports, backups, schedules or price editing.
- O5: full directories/history, generic API caching or Clerk credentials as offline identity.
- O6: automatic merges, amount corrections/refunds or permission/MFA weakening.
- O7: globally live ordering, instant disconnected revocation or a broad online freeze.
- O8: hardware attestation, tamper-proof clock, compromised-app protection or device/storage-loss recovery guarantees.
- O9: doctor discovery of visits first created on another disconnected device.
- Automatic sync is Plan 9; actual role capture/history/application is Plans 10-15; online recovery return/reconciliation is Plan 16; physical-device/rollout qualification is Plan 17. This phase remains capture-disabled until its dependent workflows pass.

## Acceptance

- Spec: AC18, AC19, AC20, AC21.

- Primary AC18-AC21 each map once above. D1-D22 remain binding and no cached identity becomes live auth.
- No server schema migration is expected here; it consumes prior device/grant/recovery data and Plan 6's local vault version. Existing APIs, online MFA and cache boundaries remain enforced.

## Verification

- Existing: `npm run lint`, `npm run build`, `npm run db:validate`, `git diff --check`.
- New unit file command: `node tests/unit/offline-clock.test.js`.
- New config/suites then use existing script with explicit new arguments: `npm run test:e2e -- --config playwright.offline.config.js tests/e2e/offline-unlock.spec.js tests/e2e/offline-vault.spec.js`. The new config must run the production build and preview, not Vite development.
- Run affected existing auth/browser smoke tests separately with the existing Playwright config; keep synthetic fixture proof distinct from real MFA evidence. Final Plan 17 owns the broader regression/fault matrix.
- Manual: install on a supported physical device, prepare online, close/reopen offline, unlock, lock/expire, reopen online and follow recovery with the same account. Record any missing fixture/service evidence as unverified.

## Expert skills to apply

- `lean-build`: isolate the local role workspace and reuse existing online auth rather than modifying every protected page.
- `migration`: preserve vault/grant compatibility and pending records through app/service-worker updates and rollback.

## Risks and stop points

- No reviewed clinic boundary/clock anomaly policy, unsupported physical browser or incomplete vault tests: keep capture disabled; do not describe the shell as clinic-ready.
- Browser/OS time can be manipulated and offline revocation is delayed. Signed scope plus anomaly checks is a bounded client policy, not hard device-owner security.
- Any failed upgrade/recovery must retain the original vault. An empty replacement is data loss, not a successful reset.
