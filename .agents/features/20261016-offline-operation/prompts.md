# Prompts: Offline operation across patient, OPD staff, secretary and doctor

Eleven plans, in dependency order. Paste one block per new session. Run the
doctor before implementation. Each step starts only after the previous one is
reviewed and shipped.

## Approval state, 2026-10-17

| Plans | Status |
| --- | --- |
| 3, 4, 5, 6, 9 | `plan-approved` (user, 2026-10-17) |
| 1 (rev 3), 2 (rev 3), 7 (rev 2), 8 (rev 2), 10 (rev 2), 11 (new) | `planned` — **need re-approval** |

The user approved ten plans, then added onsite cash to scope. That revised four
already-approved plans and added plan 11, so those five went back to `planned`.
The workflow rule is that a revised plan is stale until revalidated.

## STOP — one gate left before any of these run

Nothing below may be started until gate 2 is cleared. An implementer who reaches
this file first should read this section and stop.

### Gate 1: CLEARED, 2026-10-17

`docs/proposed-project.md:83` has been amended and approved by the user. The
paragraph now records limited offline operation as **approved scope, not
completed implementation**, and states: which reads a signed-in patient may see
from a short-lived stamped cache; that OPD staff may capture a walk-in's
details; that the assigned secretary may record arrivals, consultation outcomes
and **onsite cash** for one clinic on **one nominated device**; that the doctor
may record a diagnosis for an existing visit; that signing in always needs a
connection; that **only onsite cash** of financial actions may be queued; that
queue numbers are not issued offline; that no notification or SMS is sent during
or after an outage for a finished visit; and that an outage ends in a staff
review.

**That paragraph is now the wording plans 4 and 10 paste.** Read it from the
document; do not re-draft it, and do not paraphrase it into the module docs —
quote its substance.

Two things it deliberately did **not** change:

- `.agents/rules/project.md` Boundaries, "Never let a secretary mark a QR scan
  paid without PayMongo confirmation." Restated in the new paragraph and still
  in force. Plan 11 touches no gateway.
- `docs/proposed-project.md:67`, "Dependence On External Services", which
  remains compatible and was left alone.

The paragraph commits the project to the exclusive claim in plan 6 — "one
nominated device" is what makes the two-secretaries problem solvable. If plan 6
is ever dropped, this paragraph is wrong.

### Gate 2: there is no spec

There is no `.agents/features/20261016-offline-operation/spec.md`. `AGENTS.md`
non-negotiables: no code for a feature without an approved spec and an approved
plan. These plans carry nineteen provisional decisions (PD1-PD19, in plan 1) and
eighty-seven provisional criteria (PAC1-PAC87) that stand in for a spec.

```text
/sdd-specify offline operation across patient, OPD staff, secretary and doctor
```

The interview must settle at least:

1. Whether offline **reads** are allowed at all, and for which endpoints.
2. Which writes may queue, per role. The plans propose nine endpoints.
3. **Whether clinical text may be stored client-side.** Plan 9 holds a diagnosis
   in IndexedDB until sync. If the answer is no, plan 9 is cancelled, not
   adjusted.
4. What a patient is told when a queued action is rejected hours later.
5. Retention: queued items, server receipts, staged diagnoses, claims.
6. Whether a cold offline start may ever reach a signed-in view, which would
   mean persisting account data to browser storage. PD6 says no.
7. The clock-skew tolerance for device-recorded timestamps (plan 7).
8. **Whether any financial action may be queued at all, and if so that it is
   onsite cash only.** If the answer is no, plan 11 is cancelled and plans 1
   and 2 revert their revision-3 changes. If yes, the spec must also settle
   what happens when the bill moved while the cash was in the drawer, and when
   the patient paid online during the same outage — both end in a person owing
   or being owed money.

Then write `design.md` — this is a high-risk lane with three new Prisma models,
three migrations, a concurrency contract, a cross-device ordering contract and a
privacy boundary. After the spec and design exist, **revisit all ten plans** and
replace every PD and PAC id with the spec's own D and AC ids. The plans are
stale until that is done.

## The dependency order, and why

```
1 receipt ──► 2 outbox ──► 3 offline shell ──► 4 patient UI
                 │              │
                 │              ├──► 5 staff registration
                 │              │          │
                 │              ├──► 6 exclusive claim
                 │              │          │
                 │              │          ▼
                 │              │     7 history replay ──► 9 doctor diagnosis
                 │              │          │                      │
                 │              │          ▼                      │
                 │              └──► 8 secretary board ◄──────────┘
                 │                         │
                 │                         ▼
                 │                   11 offline cash
                 │                         │
                 └─────────────────────────┴──► 10 reconciliation review
```

Plan 1 first because every later replay depends on being applied at most once.
Plan 11 after 7 and 8 because a cash payment needs a **completed** visit, and
completion only exists once plan 7 lands. Plan 10 last because every earlier
plan sends its failures there.

The deepest chain in the feature is three replays long and crosses two devices:
**diagnosis (plan 9, doctor's device) → completion (plan 7, secretary's device)
→ cash (plan 11, secretary's device)**. Each link is a transient 409 that keeps
its item queued. Test both arrival orders.

| Plan | Title | Est. |
| --- | --- | --- |
| 1 | Replay idempotency and the allowlist (**rev 3**) | ~340 |
| 2 | The client outbox (**rev 3**) | ~380 |
| 3 | Offline shell and cached reads (**rev 2**) | ~350 |
| 4 | Patient pending-actions UI and docs | ~340 |
| 5 | OPD staff offline registration | ~300 |
| 6 | Exclusive offline queue claim | ~290 |
| 7 | Consultation history replay | ~390 |
| 8 | Secretary offline board (**rev 2**) | ~390 |
| 9 | Doctor offline diagnosis | ~260 |
| 10 | Outage reconciliation review (**rev 2**) | ~350 |
| 11 | Onsite cash, taken offline | ~340 |

About 3,730 lines of diff in total. This is a large feature; plans 1-4 can ship
and be useful on their own, 5-10 are the personnel half, and 11 is the only one
where money changes hands.

## Each plan

Substitute the file name. The three blocks are the same for every plan.

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261016-offline-operation/<plan file>
```

Then in a new session:

```text
/sdd-review .agents/features/20261016-offline-operation/<plan file>
```

After a pass:

```text
/sdd-ship .agents/features/20261016-offline-operation/<plan file>
```

Note: `pwsh` is not installed on the author's machine. Under Windows PowerShell
run `& .\scripts\sdd-doctor.ps1 -Path .` instead.

The files, in order:

1. `plan-1-replay-idempotency-server.md`
2. `plan-2-client-outbox-engine.md`
3. `plan-3-offline-shell-and-cached-reads.md`
4. `plan-4-pending-actions-ui-and-docs.md`
5. `plan-5-offline-patient-registration.md`
6. `plan-6-exclusive-offline-queue-claim.md`
7. `plan-7-consultation-history-replay.md`
8. `plan-8-secretary-offline-board.md`
9. `plan-9-doctor-offline-diagnosis.md`
10. `plan-11-offline-cash-payment.md`
11. `plan-10-outage-reconciliation-review.md`

Note the order: **plan 11 is built before plan 10**, because plan 10's review
has to render plan 11's three money rows and sort them to the top.

## What each reviewer must check by hand

**Plan 1** — the migration is additive and its rollback refuses to drop
`IN_FLIGHT` receipts. `replayGuard` is mounted on exactly the allowlisted routes
and nowhere else; a surplus mount site is a finding. A request with no
`Idempotency-Key` behaves exactly as before. The new suite is registered in
**both** `package.json` files.

**Plan 2** — open IndexedDB and confirm a queued row holds **no** `Authorization`
value, token or password. The idempotency key is attached on the **first**
attempt; if it is generated only at replay, a timed-out request can double-apply
and that is blocking. The drain is serial and stops on 401. No new dependency.

**Plan 3** — **the shared-device leak.** The read cache is origin-scoped, not
user-scoped. Confirm by experiment that patient A's cached data cannot be read
after signing out. If that is not airtight, the runtime cache must not ship.
Exactly four cached endpoints, none of them payment, document, report,
directory, `/auth/me` or personnel. `main.jsx` still renders correctly
**online** — the gate move touches the application root for all four roles, so
`auth-smoke` and `landing-layout` must pass unedited.

**Plan 4** — `styles.css` byte-identical, with the checksum recorded. The three
statuses exist only in `statusTone.js`, using an existing tone and glyph. An
`OFFLINE_REPLAY_INDETERMINATE` row offers **no** retry control. No queued action
is rendered as though the server accepted it. The `proposed-project.md` wording
is the user's approved text.

**Plan 5** — a replayed registration creates a patient and **nothing else**;
assert the appointment and queue counts are unchanged. The duplicate conflict
surfaces masked candidates and merges nothing. The local validation is the
server's schema, not a hand-copied regex — if `getBusinessDateText` could not be
shared, check what was done instead.

**Plan 6** — **the exclusivity must be a database constraint.** If two
secretaries acquiring concurrently can both succeed, the plan's only guarantee
is gone; a read-then-insert in JavaScript is a blocking finding. Acquiring is
not allowlisted. `lastIssuedNumber` is untouched by a claim.

**Plan 7** — the most dangerous plan. Grep the diff for `assignQueueEntry` and
`enqueueThirdInLineSms`: **neither may appear.** Assert notification and SMS
counts are unchanged across a replayed batch. `currentlyServingNumber` is never
written. Recorded timestamps are stored, not `now()`, and impossible ones are
**rejected rather than clamped** — a clamped timestamp is a falsified record.
Both arrival orders of the diagnosis/completion pair reach the same final state.

**Plan 8** — the board can never be mistaken for the live queue. No claim means
read-only. A history item with no `patientId` is never sent. The working store
is separate from the outbox. `styles.css` byte-identical.

**Plan 9** — the live `PATCH /appointments/:id/diagnosis` and both guards at
`doctorModuleService.js:1057-1065` and `:1368-1374` are **unchanged**; run the
live route's own tests as a regression. An expired item holds no diagnosis text.
No UI reads a stored diagnosis back for display. The new service is its own
file — `doctorModuleService.js` is already 1320 lines against a 500 limit.

**Plan 11** — **money changes hands here.** Grep the diff for every PayMongo
function name: **none may appear**, and there must be a test asserting the
gateway client was not invoked even when the bill carries a live QR or checkout
session. `method` is a Zod literal `"CASH"`, not the enum. `recordSecretaryPayment`
is **not** reused — it makes two outbound gateway calls at
`staffOperationsService.js:560-574` and accepts four other methods. A stale
`billRevision` posts **neither** figure. A queued cash item has no expiry and
cannot be discarded without a confirmation naming the amount. `paidAt` is the
collection time, not the replay time. The new service is its own file —
`staffOperationsService.js` is already 1341 lines against a 500 limit. And
confirm `20261003-payment-checkout-integrity` was committed before any of this
was built.

**Plan 10** — role scoping of the read endpoints, tested directly: a secretary
must not see another doctor's unapplied diagnoses. No new mutating endpoint, no
new permission. No retry control for indeterminate or blocked rows — assert the
absence. A keyboard-only pass through every decision.

## After plan 10

```text
/sdd-converge .agents/features/20261016-offline-operation/
```

Then settle two things with the user:

- Whether `appointment.create` stays on the patient allowlist. It is the
  highest-value and highest-risk patient entry: a booking queued offline can be
  rejected hours later.
- Whether the operating procedure is written and trained: counter machines on a
  UPS, the app left signed in with the tab open, paper slips kept until the sync
  confirms, the secretary's written rule for honouring priority by judgment
  during an outage, and — now that cash is in scope — **a paper receipt for
  every offline cash payment and a drawer count against the queued total before
  anyone goes home.** **None of these are code, and the feature is unsafe
  without them.**

## Sequencing against other features

`.agents/state/tasks.md` shows two features mid-flight that own files these
plans touch:

- `20261002-assisted-patient-account-setup` — plans 1-2 built, operational
  checks pending. It owns `server/src/services/walkInService.js`, which **plan 5
  extends**, and the duplicate-comparison presentation **plan 10 reuses**.
- `20261002-patient-directory-archive` — plans 6-9 approved, unbuilt. Its plans
  touch `queueService.js` and `staffService.js`, which **plan 7** reads closely.
- `20261003-payment-checkout-integrity` — four plans implemented and
  independently reviewed, `npm run check` passed, **but not committed**. It owns
  `staffOperationsService.js` and `paymentService.js`, which **plan 11** builds
  beside and reads for the `billRevision` precedent. The whole payment domain
  has just been reworked and none of it is in a commit. **Ship that feature
  before starting plan 11** — building on an uncommitted rework of the same
  files breaks both attribution and review.

The workflow rule is one feature at a time per file. Run `git status` before
each plan and stop if a file it needs carries another feature's changes.

## All in one session (optional)

Do not use this shortcut for High-risk work or for changes to the SDD kit
itself. Independent review is part of the control, not an optional speed mode.
This feature is High-risk, so the shortcut does not apply to any of its plans.
