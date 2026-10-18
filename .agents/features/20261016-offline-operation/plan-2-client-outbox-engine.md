---
artifact: plan
schema: 1
feature: 20261016-offline-operation
revision: 3
status: planned
risk: high-risk
---

# Plan 2: The client outbox — storage, enqueue and replay

> **Revision 2, 2026-10-16.** The outbox now serves four roles, not one. Two
> rules are new: a **transient** 409 keeps an item retryable (PD12, needed by
> the circular diagnosis/completion dependency), and expiry is **per route**
> rather than a flat 24 hours (PD13, diagnoses expire at end of clinic day).
> PAC7-PAC13 are unchanged; PAC29 and PAC30 are new.
>
> **Revision 3, 2026-10-17.** Onsite cash is in scope (plan 11). Three changes:
> `OFFLINE_PAYMENT_VISIT_NOT_COMPLETE` joins `TRANSIENT_REPLAY_CODES`, because
> billing requires a completed visit and that is now **three** replays deep
> (diagnosis → completion → payment); a `payment.cash` item **never expires
> automatically** (PAC76); and a failed `payment.cash` item is marked as needing
> attention rather than discardable (PAC77). PD19: money has changed hands, so
> no automatic rule may make a cash record disappear.

- Feature: `.agents/features/20261016-offline-operation/spec.md` — **DOES NOT EXIST YET**
- Design: `.agents/features/20261016-offline-operation/design.md` — **REQUIRED, NOT WRITTEN**
- Implements decisions: PD1, PD2, PD3, PD4, PD7, PD8 (provisional)
- Spec revision: none
- Depends on: **plan 1 implemented, reviewed and shipped.** Without the server
  receipt a replay can double-apply, and a retry after a timeout is unsafe.
- Status: planned - REVISED after approval, needs re-approval; see "Blocked by": gate 2, the missing spec, is still open
- Estimate: about 380 lines of diff; split point: after phase 3, deferring the
  replay loop (phase 4) to a second reviewable part

## Blocked by

Gate 2 in plan 1 — the missing spec. Gate 1, the
`docs/proposed-project.md:83` amendment, was cleared on 2026-10-17. Plus plan 1 itself.

## Provisional contract

The PD table in
[plan 1](plan-1-replay-idempotency-server.md) is the contract for this feature;
read it first. The decisions this plan implements:

- **PD2** — the five eligible routes. The client list is a *convenience mirror*;
  the server's mount sites are authoritative. A client bug can only fail to
  queue something, never widen what the server accepts.
- **PD3** — a queued action replays as the same HTTP request plus an
  `Idempotency-Key` header.
- **PD7** — a queued item expires after 24 hours and is never replayed after
  that.
- **PD8** — raw IndexedDB. No `idb`, no new dependency.

### Provisional acceptance criteria owned by this plan

- PAC7: WHILE the device has no usable connection, WHEN the patient performs an allowlisted action, THE SYSTEM SHALL store that action locally and tell the patient it is queued, not that it succeeded.
- PAC8: WHEN connectivity returns, THE SYSTEM SHALL replay queued actions in the order they were created, one at a time.
- PAC9: THE SYSTEM SHALL NOT store a Clerk token, password, or any bearer credential in the outbox, and SHALL acquire a fresh token at replay time.
- PAC10: IF a queued action is older than 24 hours, THEN THE SYSTEM SHALL mark it expired and SHALL NOT send it.
- PAC11: IF a replay returns 401, THEN THE SYSTEM SHALL stop the drain and leave the remaining items queued.
- PAC12: IF a replay returns a 4xx other than 401, THEN THE SYSTEM SHALL mark that item failed, keep the server's message, and continue with the next item.
- PAC13: WHEN the first attempt of an allowlisted action is made, THE SYSTEM SHALL attach an idempotency key to that first attempt, so that a timed-out request and its replay cannot both take effect.
- PAC29: IF a replay is refused because another device's half of the same consultation has not synced yet, THEN THE SYSTEM SHALL keep that item queued and retry it later, and SHALL NOT mark it failed.
- PAC30: THE SYSTEM SHALL expire each queued action according to its own route's retention, and SHALL expire a captured diagnosis at the end of the clinic day on which it was recorded.
- PAC76: THE SYSTEM SHALL NOT expire, discard or automatically remove a queued cash payment, whatever its age.
- PAC77: IF a queued cash payment is refused, THEN THE SYSTEM SHALL keep it, mark it as needing attention, and SHALL NOT offer to discard it without an explicit confirmation that names the amount.

## Goal

A patient who loses connection mid-action gets "queued", not "failed" and not a
false "saved". The action sits in IndexedDB with the idempotency key it was
first sent with, and a serial drain replays it when the browser reports a
connection, resolving each item to applied, failed-with-a-reason, or expired.
No credential is ever stored.

## Evidence (checked in the repository)

- `client/src/services/api.js:12-18`: the single axios instance, `timeout:
  15000`. One interceptor pair covers every call in the app.
- `client/src/services/api.js:20-28`: the request interceptor resolves a token
  per request via `accessTokenProvider` and only sets it
  `if (token && !config.headers.Authorization)`. Two consequences: a replay
  automatically gets a **fresh** token (PAC9), and the "set it only if absent"
  guard is the exact shape to copy for the idempotency key (PAC13).
- `client/src/services/api.js:30-73`: the response interceptor. It already
  dispatches `window` events (`sessionExpiredEvent` at `:60`,
  `personnelMfaRequiredEvent` at `:68`), so an `outboxChangedEvent` follows an
  established pattern rather than adding one.
- `client/src/services/api.js:94-96`: `getApiError` already distinguishes
  `error.request` (a request was made, no response arrived) from an HTTP error.
  That branch is the offline signal this plan hooks.
- `client/src/services/api.js:14`: because the timeout is 15 s, a slow network
  produces the *same* no-response error as being offline — the request may have
  reached the server. This is precisely why PAC13 puts the key on the first
  attempt and why plan 1 must land first.
- `client/src/contexts/AuthContext.jsx:112`: `setApiAccessTokenProvider(() =>
  getToken())`, registered in an effect keyed on `getToken`, torn down on
  unmount. The outbox must therefore never assume a provider exists; if
  `accessTokenProvider` is null the drain stops rather than sending an
  unauthenticated request.
- `client/src/services/patientService.js:37-45, 85-102`: the five eligible
  calls — `bookAppointment` (`:37`), `cancelAppointment` (`:42`),
  `createMedicalRequest` (`:85`), `cancelMedicalRequest` (`:90`),
  `markMedicalRequestRead` (`:97`). Each returns `response.data.<thing>`, so a
  queued call cannot return a real entity and must reject distinguishably.
- `client/src/services/patientService.js:57-73, 116-126`: the payment and
  record-claim calls that must **not** be enqueued.
- `server/prisma/schema.prisma:713-737`: `Notification` carries
  `attemptCount`, `lastAttemptAt`, `failureReason`, `status`. The outbox record
  uses the same field names so the two outboxes read alike.
- `client/package.json`: scripts are only `dev`, `build`, `preview`. **There is
  no client test runner** — no vitest, no jest, no testing-library. This drives
  the Tests section below and is an open decision.
- `playwright.config.js:14-27`: Playwright starts the **dev** servers and runs
  `chromium` with `channel: "chrome"`.
- `tests/e2e/` holds `auth-smoke.spec.js`, `faq.spec.js`,
  `landing-layout.spec.js`; there is no `tests/unit/` yet. The root `lint`
  script already globs `tests`.

## Phases

### Phase 1: the eligibility mirror (pure, no browser API)

- New `client/src/utils/outboxRules.js`, importing nothing:
  - `OFFLINE_ELIGIBLE_ROUTES`: the five entries, each `{ routeKey, method,
    pattern }` where `pattern` is a `RegExp` over the axios `url`.
  - `matchEligibleRoute(method, url)` → `routeKey` or `null`.
  - `ROUTE_RETENTION`: per-route retention, because one flat window is wrong
    for clinical text and wrong again for money (PD13, PD19, PAC30, PAC76):
    - `diagnosis.offline` → **end of the clinic day the item was created on**,
      expressed as a function of `createdAt`, not a duration. A diagnosis
      captured at 22:00 does not get until 22:00 tomorrow.
    - `payment.cash` → **never expires.** `retentionDeadline` returns
      `Infinity`, and `isExpired` is always false for it. The hospital is
      holding the patient's money; no timer may erase the only record of that.
    - every other route → 24 hours.
  - `retentionDeadline(routeKey, createdAt)` → the absolute instant it expires.
  - `isExpired(routeKey, createdAt, now)` → built on the above.
  - `TRANSIENT_REPLAY_CODES`: the 409 codes that keep an item retryable (PAC29).
  - `compareQueueOrder(a, b)` → `createdAt` ascending, id as the tiebreak.
- Pure functions only, so they are testable by `node` without a DOM (see Tests).

### Phase 2: the store

- New `client/src/services/outbox.js`: raw IndexedDB, database `eopd-outbox`,
  version 1, one object store `actions`, `keyPath: "id"` where `id` **is** the
  idempotency key, plus an index on `createdAt`.
- Record shape — note what is absent:
  `{ id, routeKey, method, url, body, createdAt, status, attemptCount,
  lastAttemptAt, failureCode, failureReason }`.
  `status` is one of `PENDING | FAILED | EXPIRED`.
  **No token, no Authorization header, no password, no full request config.**
  (PAC9)
- Exports: `enqueue(record)`, `listActions()`, `countPending()`,
  `updateAction(id, patch)`, `removeAction(id)`, `clearResolved()`.
- Every call wrapped so a blocked or unavailable IndexedDB (private window,
  blocked site data) **degrades to no outbox** rather than throwing into the
  axios chain. If the store cannot open, the request fails exactly as it does
  today.

### Phase 3: enqueue on a failed send

- In `client/src/services/api.js`:
  - Request interceptor (extend `:20-28`): if
    `matchEligibleRoute(config.method, config.url)` returns a key and
    `config.headers["Idempotency-Key"]` is absent, set it to
    `crypto.randomUUID()`. Mirrors the existing `if (token && !...)` guard.
    (PAC13)
  - Response-error interceptor (extend `:32-72`): when there is **no**
    `error.response`, the request was eligible, it carries an
    `Idempotency-Key`, and it was not already a replay, then `enqueue(...)` and
    reject with the error annotated `error.eopdQueued = true` and
    `error.eopdQueuedId = <key>`. Dispatch `outboxChangedEvent`.
  - Export `export const outboxChangedEvent = "eopd:outbox-changed";` and
    `export function isQueuedOffline(error)`, beside the existing
    `isExpiredSessionError` at `:75`.
  - Extend `getApiError` (`:82-97`) so a queued error returns a queued-not-saved
    message instead of "Unable to connect to the server." (PAC7)
- Rejecting rather than resolving is deliberate: `bookAppointment` and the
  other four return `response.data.<thing>`, and resolving with a fake entity
  would make every caller believe a real appointment exists. Callers that have
  not been taught about the outbox still show an error, which is the safe
  default.

### Phase 4: the replay loop

- New `client/src/services/outboxReplay.js`:
  - `drainOutbox()`: guarded by a module-level in-flight flag so one tab runs
    one drain. Loads `PENDING` items, sorts with `compareQueueOrder`, and sends
    them **one at a time** (PAC8), each as
    `api.request({ method, url, data: body, headers: { "Idempotency-Key": id } })`.
  - Before each send: `isExpired(routeKey, createdAt, Date.now())` →
    `status: EXPIRED`, skip, never send. (PAC10, PAC30) An expired
    `diagnosis.offline` item must also have its `body` cleared when it is marked
    expired, so unsent clinical text does not sit on the device indefinitely
    waiting for someone to press Discard.
  - If `accessTokenProvider` is unavailable, stop the drain without sending.
  - Outcomes, checked in this order:
    - 2xx → `removeAction(id)`.
    - 401 → stop the drain, leave items `PENDING`. (PAC11)
    - 409 with `details.code === "OFFLINE_REPLAY_INDETERMINATE"` → `FAILED`,
      store the code and message, continue. (PAC12)
    - **409 with a code in `TRANSIENT_REPLAY_CODES` → leave `PENDING`**,
      increment `attemptCount`, set `lastAttemptAt`, and continue to the next
      item. Do **not** mark it failed and do **not** stop the drain. (PAC29)
      The set is exactly
      `["OFFLINE_CONSULTATION_HALF_MISSING", "OFFLINE_DIAGNOSIS_PENDING",
      "OFFLINE_PAYMENT_VISIT_NOT_COMPLETE"]`, raised by plans 7, 9 and 11 when
      something this item depends on has not arrived yet. Defined in
      `outboxRules.js` so it is testable without a browser.
      The third is the deepest chain in the feature: a cash payment needs a
      completed visit (`staffOperationsService.js:526-531`), completion needs a
      diagnosis, and the diagnosis may be on another device — **three replays
      deep**. The attempt cap below is what stops it spinning forever.
    - other 4xx → `FAILED` with the server's own message, continue. (PAC12)
    - 5xx or no response → increment `attemptCount`, set `lastAttemptAt`, leave
      `PENDING`, stop the drain.
  - A `PENDING` item that has been attempted more than a bounded number of times
    (say 20) stops being retried automatically and is surfaced for a human
    instead, so a permanently-missing other half cannot retry forever.
  - On **each** success, dispatch a new `eopd:outbox-item-applied` event
    carrying `{ routeKey, id, response }`. This is how a later item learns an
    identifier only the server could mint: plan 8's board listens for a
    `patient.register` success and patches the real `patientId` into its own
    pending history item before that item is sent. The drain is serial and in
    creation order, so the registration always replays before the history that
    depends on it.
    - A queued item whose dependency has not been satisfied yet must not be
      sent. Plan 8 marks such an item `PENDING` with a local blocked flag and
      the drain skips it; it is **not** an error state.
  - After the drain, dispatch `outboxChangedEvent` and a new
    `eopd:outbox-drained` event so pages refetch.
  - `startOutboxReplay()`: attaches a `window` `online` listener and runs one
    drain on start if `countPending() > 0`. Returns a teardown function.
- Wire `startOutboxReplay()` where the authenticated app mounts. It must run
  only for a signed-in patient — not on the public landing page — so it belongs
  inside the authenticated tree, not in `main.jsx`.
- Multiple tabs share IndexedDB and may drain at once. That is safe only
  because of plan 1's `@@unique([userId, idempotencyKey])`: one tab applies,
  the other receives the stored response. Do not add a cross-tab lock.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T2.1 | plan 1 | `client/src/utils/outboxRules.js` | PAC2 mirror, PAC10 | `tests/unit/outbox-rules.test.js` |
| T2.2 | T2.1 | `client/src/services/outbox.js` | PAC9 | unit test on the record shape; manual IndexedDB inspection |
| T2.3 | T2.2 | `client/src/services/api.js` | PAC7, PAC13 | Playwright offline spec |
| T2.4 | T2.3 | `client/src/services/outboxReplay.js` | PAC8, PAC11, PAC12 | Playwright offline spec |
| T2.5 | T2.4 | authenticated mount point | PAC8 | Playwright offline spec |

## Tests

- `tests/unit/outbox-rules.test.js`, run with plain `node` (the precedent is
  `server/tests/unit/appointment-intervals.test.js`, run as
  `node tests/unit/appointment-intervals.test.js`). Covers: each of the five
  routes matches; every excluded route does **not** match, named one by one;
  expiry at 23 h 59 m and 24 h 01 m; ordering with equal timestamps. Register
  it in the root `package.json` `test` chain.
- Playwright `tests/e2e/offline-outbox.spec.js` using
  `context.setOffline(true)`: queue a cancellation offline, see the queued
  message, go online, see it applied. **Needs Clerk keys and a signed-in
  patient**, so it may not run in every environment — say so in the
  implementation report rather than claiming a pass.
- Not covered by any automated test, and must be checked by hand: the
  IndexedDB record genuinely contains no `Authorization` value (open the
  Application tab and read a queued row).

## Out of scope

- Everything excluded in plan 1's table.
- Any offline **read** or cached data → plan 3.
- The visible pending-actions list, conflict presentation, banner → plan 4.
- Showing optimistic data as though it were saved. The outbox reports "queued".
- A cross-tab drain lock.
- A retry button (plan 4 owns the UI; this plan exposes `updateAction` so a
  `FAILED` item can be set back to `PENDING`).

## Acceptance

- Spec: PAC7-PAC13.
- Technical: no new dependency; no credential in IndexedDB; every store call
  survives IndexedDB being unavailable; `outboxRules.js` imports nothing;
  `api.js` stays under 300 lines or is split; a request to a non-eligible route
  gets no `Idempotency-Key`.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run test` (with the new unit
  test registered), `npm run test:e2e`.
- Manual: with devtools set to offline, cancel an appointment, confirm the
  queued message and the IndexedDB row, confirm no `Authorization` value in it,
  go online, confirm the cancellation lands and the row disappears.

## Expert skills to apply

- none. Only workflow `sdd-*` skills exist in `.agents/skills/`.

## Risks and stop points

- **There is no client test runner.** Everything beyond the pure rules module
  can only be proven in Playwright, which needs Clerk keys and a Chrome
  channel. Adding vitest is a new dependency and therefore "ask first" in
  `project.md`. The implementer must not add it unilaterally — report the gap
  and let the user decide.
- **`crypto.randomUUID()` needs a secure context.** It is present on
  `localhost` and HTTPS, absent on a plain-HTTP LAN address. `npm run
  dev:tunnel` is HTTPS, so this is fine for the documented flows, but if the
  key cannot be generated the request must proceed **without** one rather than
  throw, and then it is simply not queueable. Verify before relying on it.
- **A queued `appointment.create` can expire or conflict**, so the patient may
  believe a booking is coming and get a failure hours later. This is the
  weakest point of the whole feature. If the user is not satisfied with plan
  4's presentation, drop `appointment.create` from the allowlist and keep the
  outbox to cancellations and reads.
- **Rejecting with `eopdQueued`** changes what five call sites see. Read each
  caller before changing `getApiError`; if any treats every rejection as fatal
  in a way that loses the queued state, fix the caller in plan 4, not here.
- Three failed review rounds: stop and ask the user.
