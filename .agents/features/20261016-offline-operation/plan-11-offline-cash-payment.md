---
artifact: plan
schema: 1
feature: 20261016-offline-operation
revision: 1
status: planned
risk: high-risk
---

# Plan 11: Onsite cash, taken offline

- Feature: `.agents/features/20261016-offline-operation/spec.md` — **DOES NOT EXIST YET**
- Design: `.agents/features/20261016-offline-operation/design.md` — **REQUIRED, NOT WRITTEN**
- Implements decisions: PD17, PD18, PD19 (provisional)
- Spec revision: none
- Depends on: plans 1 (rev 3), 2 (rev 3), 3, 6, 7 and 8 shipped. A cash payment
  needs a **completed** visit, so plan 7 must land first.
- Status: planned
- Estimate: about 340 lines of diff; split point: after phase 3, deferring the
  capture UI (phase 4) and the suite (phase 6) to a second reviewable part
- **Money changes hands in this plan.** It is the only one where a failed
  replay means the hospital is already holding the patient's cash.

## Blocked by

1. **Gate 1: CLEARED, 2026-10-17**, and it covers this plan explicitly. The
   amended `docs/proposed-project.md:83` states that "Of financial actions only
   onsite cash may be queued; card, e-wallet, hosted checkout, discount
   settlement, and refunds require an active connection, and the secretary
   still cannot mark a QR scan paid without PayMongo confirmation." That
   sentence is this plan's authority **and its ceiling** — it permits exactly
   what PD17 permits and nothing more.
2. **Gate 2: still blocking. No approved spec**, plus plans 1-3 and 6-8.

## Provisional contract

The PD table in [plan 1](plan-1-replay-idempotency-server.md) is the contract.
This plan implements:

- **PD17** — `method: "CASH"` only. Never `CARD`, `E_WALLET`, `ONLINE` or
  `FULL_DISCOUNT`; never a QR, a checkout session, a gateway sync, a
  verification review or a refund.
- **PD18** — the capture records the `billRevision` it was taken against, and
  the replay refuses on mismatch. The amount is never silently adjusted.
- **PD19** — a refused cash replay is an operational incident surfaced by name
  and amount, never auto-retried away.

### Provisional acceptance criteria owned by this plan

- PAC78: WHILE offline, WHEN the secretary takes cash for a completed consultation, THE SYSTEM SHALL record the amount, the bill it was taken against and the time, and SHALL queue it for sending.
- PAC79: THE SYSTEM SHALL accept only cash for an offline payment, and SHALL refuse any other method at the device and again at the server.
- PAC80: WHEN an offline cash payment is replayed, THE SYSTEM SHALL record it exactly as an onsite cash payment made at that moment would be recorded, with the collection time preserved.
- PAC81: IF the bill has been revised since the cash was taken, THEN THE SYSTEM SHALL refuse the payment, report the old and new amounts, and SHALL NOT post either figure.
- PAC82: IF the visit is not yet completed when the payment is replayed, THEN THE SYSTEM SHALL refuse it transiently so it is retried, and SHALL NOT create a payment record.
- PAC83: IF the bill has already been settled — by the patient online, or by anyone else — THEN THE SYSTEM SHALL refuse the cash payment and report that a refund is owed, with the amount.
- PAC84: WHEN the same offline cash payment is replayed twice, THE SYSTEM SHALL record it once.
- PAC85: THE SYSTEM SHALL NOT contact the payment gateway while replaying an offline cash payment.
- PAC86: WHILE cash payments are queued, THE SYSTEM SHALL show the secretary how many and the total amount, so the drawer can be reconciled.
- PAC87: THE SYSTEM SHALL record that each offline cash payment was captured offline, under which claim, and by whom.

## Goal

A secretary can still take cash during an outage. She sees the amount due from
the bill as it stood when she last had a connection, takes the money, writes a
paper receipt, and the capture waits on her device with the bill revision it was
based on. On reconnect it posts as an ordinary onsite cash payment with its real
collection time — or it is refused, loudly, with the amount named, because the
bill moved or the patient already paid. Nothing about the gateway is touched.

## Evidence (checked in the repository)

- `.agents/rules/project.md` Boundaries: "Never let a secretary mark a QR scan
  paid without PayMongo confirmation." This forbids **gateway** money without
  confirmation. Cash has no gateway and nothing to confirm — the secretary
  physically holds it. This is why PD17 permits cash and nothing else, and the
  distinction must be stated in `design.md` so nobody later reads this plan as
  licence to widen the method list.
- `.agents/decisions/0001-payment-release-reverification-exceptions.md`:
  accepted, and "Do not require an additional Clerk reverification challenge
  for … patient and doctor-secretary payment actions." It also warns: "New
  payment and release routes must follow this exception only when they
  implement the same approved actions." Recording onsite cash **is** that
  approved action, so the new route carries no reverification — and that
  reasoning must be cited in the route's comment.
- `server/prisma/schema.prisma`, `enum PaymentMethod`: `CASH | CARD | E_WALLET |
  ONLINE | FULL_DISCOUNT`. Only the first is in scope.
- `server/prisma/schema.prisma`, `model PaymentRecord`: `appointmentId String?
  @unique` — **one payment per appointment**, so a duplicated replay collides at
  the database. `billRevision Int @default(0)` is the staleness field PD18 uses.
  `isPosted`, `paidAt`, `onsitePaymentRequestedAt`, `recordedById`,
  `verifiedById`, `verifiedAt` all already exist. There is **no receipt or OR
  number anywhere in the schema** (verified by grep), so unlike the queue there
  is no scarce ordered resource to allocate offline.
- `server/src/services/paymentService.js:558`: `current.billRevision !==
  payment.billRevision` — the existing precedent for refusing on a stale bill
  revision. Follow it rather than inventing a comparison.
- `server/src/routes/doctorModuleRoutes.js:141-145`: `POST
  /appointments/:id/payment`, `authorizeRoles("DOCTOR_SECRETARY")`, **no
  `requireReverification`** — consistent with decision 0001.
- `server/src/controllers/doctorModuleController.js:277-282`: `savePayment`
  parses `recordPaymentSchema` and calls `recordSecretaryPayment`.
- `server/src/common/validators/operationsSchemas.js:10-46`:
  `recordPaymentSchema` — `subtotal`, `totalDiscount`, `amountPaid`, `method`,
  `paymentProvider`, `externalReference`, `servicePriceRuleId`, `lineItems`,
  with refinements that the discount cannot exceed the subtotal and that
  "Onsite payments must cover the full amount due". **Every rule is local**, so
  the device can validate with the same object.
- `server/src/services/staffOperationsService.js:510-520`:
  `recordSecretaryPayment(userId, appointmentId, input)` resolves the secretary
  and scopes the appointment to `secretary.assignedDoctorId`.
- `server/src/services/staffOperationsService.js:526-531`: **the dependency
  that makes this three replays deep** — "Record the consultation charge after
  the appointment is completed." A visit completed only in plan 7's replay is
  not `COMPLETED` until that lands. PAC82.
- `server/src/services/staffOperationsService.js:532-543`: an existing payment
  with status `VERIFIED` or `PENDING_VERIFICATION` is refused — "A verified
  payment cannot be edited." This is the existing protection PAC83 and PAC84
  rest on; it needs no new code, only a clearer message.
- `server/src/services/staffOperationsService.js:545-553`: `resolveBillingInput`
  then the checks that a fully discounted bill cannot record payment and that
  `amountPaid` must cover `amountDue`.
- `server/src/services/staffOperationsService.js:207-236`: inside
  `resolveBillingInput`, **with no `servicePriceRuleId` the client's own
  `subtotal` and `totalDiscount` are used** ("Manual charge"); `:238` onwards
  looks the rule up in the database instead. So a price-rule bill is recomputed
  at replay and can legitimately differ from what the secretary was shown. This
  is precisely the case PD18 and PAC81 exist for.
- `server/src/services/staffOperationsService.js:555-558`: `amountPaid > 0`
  makes the status `VERIFIED` with `verifiedAt` set immediately — cash is not
  routed through `PENDING_VERIFICATION`.
- `server/src/services/staffOperationsService.js:560-574`: it calls
  `cancelPayMongoPaymentQr` and `expirePayMongoCheckoutBeforeChange` — **two
  outbound gateway calls, before the transaction opens.** PAC85 exists because
  of these: the offline path must not inherit them. They sit before the write,
  so a gateway failure aborts before anything is stored, which is the behaviour
  to preserve by *not reusing this function wholesale*.
- `server/src/services/staffOperationsService.js` is **1341 lines** against
  `project.md`'s 500 hard limit. The new service goes in its own file.
- `20261003-payment-checkout-integrity` in `.agents/state/tasks.md`: four plans
  implemented and independently reviewed, `npm run check` passed, **but not
  committed**. The entire payment domain is freshly reworked and uncommitted.

## Phases

### Phase 1: the capture contract

- New `server/src/common/validators/offlineCashSchemas.js`:
  - `offlineCashPaymentSchema` = `recordPaymentSchema` narrowed and extended:
    - `method: z.literal("CASH")` — not the enum. The server refuses any other
      method structurally, not by a check that could be edited away. PAC79.
    - omit `paymentProvider`, `externalReference` — gateway fields, meaningless
      for cash, and accepting them would invite misuse.
    - add `billRevision: z.coerce.number().int().nonnegative()` — what the
      device was shown. PD18.
    - add `collectedAt: z.string().datetime()` — when the money was taken.
    - add `claimId: z.uuid()` — plan 6's claim, so the capture is attributable.
  - Reuse `recordPaymentSchema`'s refinements; do not restate the discount or
    full-amount rules.

### Phase 2: the endpoint

- New `server/src/services/offlineCashPaymentService.js` — its own file:
  - `recordOfflineCashPayment(userId, appointmentId, input)`:
    1. Resolve the secretary and scope the appointment to
       `secretary.assignedDoctorId`, exactly as
       `staffOperationsService.js:510-520` does. 404 otherwise.
    2. Verify plan 6's claim: live or expired-but-covering `collectedAt`,
       belonging to this user. Refuse otherwise. PAC87.
    3. Validate `collectedAt`: not in the future beyond the agreed clock-skew
       tolerance from plan 7's `design.md`, not before the appointment date.
       **Reject, never clamp.**
    4. **Visit state.** `CANCELLED` → the existing permanent 409. Not
       `COMPLETED` → **409 `{ code: "OFFLINE_PAYMENT_VISIT_NOT_COMPLETE" }`**,
       which plan 2 revision 3 keeps retryable. PAC82.
    5. **Already settled.** An existing record with status `VERIFIED` or
       `PENDING_VERIFICATION` → 409
       `{ code: "OFFLINE_CASH_ALREADY_SETTLED", amountToRefund, settledVia }`.
       This is the patient-paid-online-during-the-outage case, and the message
       must say a refund is owed. PAC83.
    6. **Bill revision.** Resolve the billing input the same way the live path
       does, then compare `billRevision` with the record's current value
       following `paymentService.js:558`. Mismatch, or a recomputed `amountDue`
       that differs from what the device was shown → 409
       `{ code: "OFFLINE_CASH_BILL_CHANGED", shownAmountDue, currentAmountDue,
       amountCollected }`. **Post neither figure.** PAC81.
    7. Write the record in one transaction: `method: "CASH"`,
       `status: "VERIFIED"`, `amountPaid`, `paidAt: collectedAt`,
       `recordedById` and `verifiedById` = the secretary, `verifiedAt:
       collectedAt`, `isPosted` set the same way the live cash path sets it —
       **read `:579` onwards and match it**, do not guess. PAC80.
    8. **No gateway call of any kind.** Not `cancelPayMongoPaymentQr`, not
       `expirePayMongoCheckoutBeforeChange`. If the bill carries a live QR or
       checkout session, that is a settled-or-changed case handled at steps 5
       and 6, so the offline path never needs to reach the provider. PAC85.
    9. Audit row recording: captured offline, the claim id, the device label,
       `collectedAt` versus the replay time, and the `billRevision`. PAC87.
- Route, beside `doctorModuleRoutes.js:141`:
  `doctorModuleRouter.post("/appointments/:id/offline-cash-payment", authorizeRoles("DOCTOR_SECRETARY"), replayGuard("payment.cash"), recordOfflineCashPaymentController);`
  with a comment citing decision 0001 for the absence of reverification and
  PD17 for why the method is a literal.
- The live `POST /appointments/:id/payment` is **not touched**.

### Phase 3: the client route and its rules

- Add `recordOfflineCashPayment(appointmentId, details)` to
  `client/src/services/doctorModuleService.js`.
- Add `payment.cash` to `OFFLINE_ELIGIBLE_ROUTES` in `outboxRules.js`, with
  `ROUTE_RETENTION` returning **no expiry** (plan 2 revision 3, PAC76), and add
  `OFFLINE_PAYMENT_VISIT_NOT_COMPLETE` to `TRANSIENT_REPLAY_CODES`.
- A negative test that the **live** payment route does not match the pattern.

### Phase 4: taking cash on the board

- On plan 8's offline board, a completed consultation offers *Take cash*:
  - Shows the amount due **as last known**, labelled as such with the time it
    was last refreshed. No cached read is added for this — plan 3's PAC31
    stands; the figure comes from page memory, so a reloaded page cannot take
    cash. Say that in the UI.
  - Cash only. No method selector, no card, no e-wallet, no QR. PAC79.
  - Captures `amountPaid`, `billRevision`, `collectedAt`, `claimId`.
  - Requires the secretary to confirm she is writing a **paper receipt**, since
    until sync that slip is the patient's only proof. A checkbox with a real
    label, not fine print.
- A persistent line: **how many cash payments are queued and their total**, so
  the drawer can be counted against it at the end of the outage. PAC86.
- A queued cash payment can never be discarded from the board. PAC77 — only
  plan 10's review may do that, with an explicit confirmation naming the amount.

### Phase 5: the review treatments

Plan 10's dialog gains three rows, at the **top** of "Needs you", above
everything else, because money is involved:

- **Bill changed** (`OFFLINE_CASH_BILL_CHANGED`) → shown amount, current
  amount, amount collected, and the difference in words. Two actions: record at
  the current amount with the difference collected or refunded at the counter,
  or escalate. Neither is a one-click retry.
- **Already settled** (`OFFLINE_CASH_ALREADY_SETTLED`) → how it was settled and
  **the amount to refund**, stated plainly.
- **Waiting for the visit to complete**
  (`OFFLINE_PAYMENT_VISIT_NOT_COMPLETE`) → a `BLOCKED` row naming what is
  missing, usually the doctor's diagnosis. No retry button; the drain handles
  it.

### Phase 6: tests

- New `server/tests/integration/offline-cash-payment-flow.test.js`, registered
  in both `package.json` files.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T11.1 | plan 7 | `offlineCashSchemas.js` | PAC79 | integration: every non-cash method refused |
| T11.2 | T11.1 | `offlineCashPaymentService.js`, one route | PAC80, PAC84, PAC85, PAC87 | integration |
| T11.3 | T11.2 | bill-revision guard | PAC81 | integration: neither figure posted |
| T11.4 | T11.2 | visit-state guard | PAC82 | integration: transient code, no record created |
| T11.5 | T11.2 | already-settled guard | PAC83 | integration: refund amount reported |
| T11.6 | plan 2 | `outboxRules.js` route, no-expiry, transient code | PAC76 | unit |
| T11.7 | plan 8 | board capture and the queued total | PAC78, PAC86 | e2e |
| T11.8 | plan 10 | three review rows | PAC77, PAC81, PAC83 | e2e |
| T11.9 | T11.2 | tests, both `package.json` files | all | runs inside `npm run test` |

## Tests

- Cash for a completed visit, replayed → one `VERIFIED` record, `method
  "CASH"`, `paidAt` equal to `collectedAt` and **not** the replay time →
  integration
- `CARD`, `E_WALLET`, `ONLINE`, `FULL_DISCOUNT` → each refused by the schema →
  integration
- **No gateway call** during replay, even when the bill carries a live QR or
  checkout session. Assert the PayMongo client was not invoked → integration.
  This is the test that keeps the `project.md` Boundary intact.
- Bill revised while offline → 409 `OFFLINE_CASH_BILL_CHANGED`, and
  `paymentRecord` is unchanged — assert no row and no amount written →
  integration
- Price rule's amount changed while offline → same refusal, exercising the
  `resolveBillingInput` recompute path at `:238` → integration
- Patient paid online during the outage → 409
  `OFFLINE_CASH_ALREADY_SETTLED` with the refund amount, and the online payment
  untouched → integration
- Visit not completed → 409 `OFFLINE_PAYMENT_VISIT_NOT_COMPLETE`, no record;
  then plan 7's completion lands, the retry succeeds → integration
- Full chain in one run: diagnosis, then completion, then cash — **and the same
  three in reverse arrival order**, reaching the same final state → integration
- Same key twice → one payment → integration
- `collectedAt` in the future or before the appointment → refused, not clamped →
  integration
- A queued cash item never expires, whatever its age → unit
- The board shows the queued count and total → e2e
- The live `POST /appointments/:id/payment` behaves identically to before →
  integration regression

## Out of scope

- Everything excluded in plan 1's table, now including every non-cash payment
  route: the live combined payment route, medical-request payment, verification
  review, QR generation and status, gateway reconciliation review, and the
  patient's own `PATCH /patient/payments/:id/pay`.
- Any gateway contact while offline or during replay. PAC85.
- `FULL_DISCOUNT` and zero-settlement. A fully discounted bill records no
  payment (`staffOperationsService.js:547-550`), so there is nothing to take
  offline, and the discount decision belongs online.
- Refunds. This plan **reports** that a refund is owed; performing one is a
  separate decision and a separate route.
- Partial payments. `recordPaymentSchema` already requires onsite payments to
  cover the full amount due, and offline is not the place to relax that.
- Receipt or OR numbering. None exists in the schema; this plan does not add
  one. The paper slip is the patient's receipt until sync.
- Changing `isPosted` semantics, bill revisions, or anything else
  `20261003-payment-checkout-integrity` established.
- Cash taken by OPD staff at the front counter. Plan 5 gives that device no
  claim and no bill; if the hospital wants counter cash too, it needs its own
  decision.

## Acceptance

- Spec: PAC76-PAC87 (PAC76 and PAC77 are owned by plan 2 revision 3; this plan
  owns PAC78-PAC87).
- Technical: `method` is a Zod literal, not the enum; no PayMongo function
  appears anywhere in the diff; the live payment route and
  `recordSecretaryPayment` are unchanged; the new service is its own file;
  `collectedAt` is stored as `paidAt`; a stale bill revision posts nothing; a
  queued cash item has no expiry; no new dependency.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run db:validate`,
  `npm run test`, `npm run test:e2e`.
- Manual: offline, complete a consultation and take cash; reconnect; confirm one
  verified cash payment with the collection time preserved. Then repeat with the
  bill edited online mid-outage and confirm the refusal names both amounts.

## Expert skills to apply

- none. Only workflow `sdd-*` skills exist in `.agents/skills/`.

## Risks and stop points

- **Cash with no record is the worst outcome in this feature.** Every other
  failure loses an intention; this one loses money that is already in a drawer.
  The paper receipt, the queued total on the board, and the no-expiry rule are
  all load-bearing. If any of them is cut, stop and ask.
- **Do not reuse `recordSecretaryPayment`.** It makes two outbound gateway calls
  at `staffOperationsService.js:560-574` and accepts four other methods.
  Reusing it would quietly make the offline path contact PayMongo and would put
  the `project.md` Boundary at risk. A separate service is the whole point.
- **`20261003-payment-checkout-integrity` is implemented, reviewed and
  uncommitted.** The payment domain has just been reworked and none of it is in
  a commit. Run `git status` before touching anything here; if that feature is
  still uncommitted, **finish and ship it first**. Building on an uncommitted
  rework of the same files is how attribution and review both break.
- **`staffOperationsService.js` is 1341 lines** against a 500 hard limit.
  Adding to it makes a known violation worse. New file, and say so.
- **The bill-revision guard must refuse, not reconcile.** A tempting shortcut is
  to accept the cash at the new amount and note the difference. That writes a
  number nobody collected. Refuse, report both figures, and let a person decide.
- **If the spec decides no financial action may be queued at all**, this plan is
  **cancelled, not narrowed** — and plans 1 and 2 revert their revision-3
  changes. Confirm before building.
- Three failed review rounds: stop and ask the user.
