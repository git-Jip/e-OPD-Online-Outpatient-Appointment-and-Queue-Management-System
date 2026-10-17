---
artifact: plan
schema: 1
feature: 20261016-offline-operation
revision: 2
status: planned
risk: high-risk
---

# Plan 10: The review after the outage

> **Revision 2, 2026-10-17.** Onsite cash entered scope. The review gains three
> money rows — bill changed, already settled and refund owed, and waiting for
> the visit to complete — which sort **above** everything else in "Needs you".
> **Plan 11 owns those rows** (its phase 5) and the criteria behind them; this
> plan's job is to order the section so money comes first and to stop treating
> every failure as equally urgent. PAC68-PAC75 are unchanged. Back to `planned`
> pending re-approval, because an approved plan's scope changed.

- Feature: `.agents/features/20261016-offline-operation/spec.md` — **DOES NOT EXIST YET**
- Design: `.agents/features/20261016-offline-operation/design.md` — **REQUIRED, NOT WRITTEN**
- Implements decisions: PD4, PD9, PD12, PD16 (their human half)
- Spec revision: none
- Depends on: plans 1-3, 5, 6, 7, 8 and 9 shipped. This plan is the place every
  earlier plan sends its failures, so it is last.
- Status: planned - REVISED after approval, needs re-approval; see "Blocked by": gate 2, the missing spec, is still open
- Estimate: about 350 lines of diff; split point: after phase 3, deferring the
  documentation (phase 5) to a second reviewable part

## Blocked by

Gate 2 in plan 1 (no spec; gate 1 was cleared on 2026-10-17), plus plans 1-3 and 5-9.

## Provisional contract

The PD table in [plan 1](plan-1-replay-idempotency-server.md) is the contract.
This plan is where four of its decisions stop being mechanisms and become
someone's job:

- **PD4** — an indeterminate replay is shown as "check before retrying", never
  as a retry button.
- **PD9** — records captured on different devices are joined **by a human**,
  because nothing else can join them.
- **PD12** — an item waiting for another device's half is shown as waiting, not
  as broken.
- **PD16** — duplicate patients are resolved by a person who checked an ID, as
  the existing counter flow already requires.

### Provisional acceptance criteria owned by this plan

- PAC68: WHEN an outage ends, THE SYSTEM SHALL show the staff member what was applied and what still needs a decision, on the device that captured it.
- PAC69: WHEN a replayed registration matched an existing patient, THE SYSTEM SHALL show the frozen comparison and SHALL require an explicit decision before either record is used.
- PAC70: IF a consultation is waiting for another device's half, THEN THE SYSTEM SHALL say which half is missing and SHALL NOT present it as failed.
- PAC71: IF a replay was refused as indeterminate, THEN THE SYSTEM SHALL tell the staff member to verify before resending and SHALL NOT offer a one-click retry.
- PAC72: IF a diagnosis expired unsent, THEN THE SYSTEM SHALL name the affected visit and tell the doctor it must be re-entered.
- PAC73: WHEN a staged diagnosis is still unapplied after its clinic day, THE SYSTEM SHALL surface it rather than discard it.
- PAC74: THE SYSTEM SHALL make every review decision attributable and audited.
- PAC75: THE SYSTEM SHALL make the review reachable and operable by keyboard, with status carried by text and glyph as well as colour.

## Goal

The outage ends with a short list, not a mystery: *these landed, these need
you*. Duplicate candidates get the existing frozen comparison and an explicit
decision. Half-synced consultations say which half is missing. Indeterminate
replays tell the person to go and look. An expired diagnosis names the visit it
belonged to. Nothing that failed disappears, and every decision is attributable.

## Evidence (checked in the repository)

- `server/src/services/walkInService.js:181-192`: the duplicate conflict —
  `AppError(..., 409, { code: "WALK_IN_DUPLICATE_CANDIDATES", candidates:
  candidates.map(maskForCounter) })`. The candidates are **already masked** for
  the counter, so this review renders what the server chose to disclose and must
  not fetch more.
- `server/src/services/walkInService.js:172-180`: the comment stating that the
  duplicate check "can be overridden by a clerk who can see that these really
  are two people" — the override is `confirmedNewPerson`, which plan 5's
  endpoint accepts. This review is where that override is exercised.
- `.agents/features/20261002-assisted-patient-account-setup/spec.md`, AC10: the
  existing record-link worklist already specifies a "frozen claimant-versus-counter
  identity comparison" for OPD Patients. **Reuse that presentation** rather than
  inventing a second comparison layout. If that feature's D6 work has not been
  built yet, follow its spec's wording and say so in the report.
- `client/src/pages/patient/PatientProfilePage.jsx:183`: the existing client
  precedent for switching on `details?.code === "PATIENT_RECORD_MATCH_FOUND"`
  and rendering masked candidates. The same shape applies here.
- `client/src/utils/statusTone.js:97-102` and `:119-134`: the single status
  registry. Plan 4 added the `offlineAction` set with `PENDING`/`FAILED`/
  `EXPIRED`; this review **reuses it** and adds at most one value, `BLOCKED`,
  for PD12's waiting state — using an existing tone and an existing glyph from
  `StatusBadge.jsx:14-27`.
- `.agents/rules/project.md`: amber = pending/needs attention, red =
  rejected/cancelled, grey = inert/expired; every badge carries a glyph;
  modals render at the page root; page-level messages are fixed toasts.
- `server/src/services/auditTrailService.js` (via the `writeAuditTrail` helper
  referenced at `walkInService.js:233-236`): the existing audit path. Every
  decision here writes one. PAC74.
- Plan 7 phase 1 defines `OfflineStagedDiagnosis.appliedAt`, which is what
  PAC73 reads. Plan 7 phase 5 deliberately never prunes unapplied rows.
- Plan 2 revision 2 keeps transient items `PENDING` with an attempt cap, after
  which they are surfaced for a human — this review is where they surface.

## Phases

### Phase 1: a server view of what is unresolved

- New `server/src/services/offlineReconciliationService.js`,
  `listOfflineReconciliation(userId)`, returning only what this user may see,
  scoped by their role:
  - staged diagnoses with `appliedAt` null, for a doctor: their own only;
  - for a secretary: unapplied staged diagnoses for her assigned doctor, and
    live or recently expired claims;
  - for OPD staff: nothing patient-identifying beyond what the duplicate
    conflict already disclosed.
- Routes, each role-narrowed, **read-only**:
  - `GET /staff/offline-reconciliation`, OPD staff;
  - `GET /doctor-module/offline-reconciliation`, doctor and secretary, narrowed
    inside the service by role as the existing module does.
- No new permission. These read the user's own unresolved work, and the existing
  role plus module permission already bound it. Adding a permission would be a
  role/permission change, which `project.md` marks "ask first".

### Phase 2: the review surface

- New `client/src/components/common/OutageReviewDialog.jsx`, rendered at the
  page root per the convention, opened from plan 4's banner and from plan 8's
  board.
- Two sections, in this order:
  1. **Needs you.** Each row: what it was in words (derived from `routeKey`,
     never a raw URL), when it was captured, its status badge, and the server's
     own message. **Money sorts first.** Any row whose `routeKey` is
     `payment.cash` appears above every other row, because the hospital is
     already holding the patient's cash. Plan 11 phase 5 supplies those three
     row treatments; this plan provides the ordering and must not bury them in
     a chronological list.
  2. **Applied.** A count and a collapsed list. Short, because the point of the
     dialog is the first section.
- Row treatments, one per failure mode:
  - **Duplicate candidate** → the frozen comparison, with two explicit choices:
    *Use the existing record* or *This is a different person* (which resends with
    `confirmedNewPerson: true`). No default, no preselection. PAC69.
  - **Waiting for the other half** (`OFFLINE_CONSULTATION_HALF_MISSING`,
    `OFFLINE_DIAGNOSIS_PENDING`) → a `BLOCKED` badge and one line naming the
    missing half: "waiting for the doctor's diagnosis" or "waiting for the
    secretary's record". No retry button — the drain handles it. PAC70.
  - **Indeterminate** (`OFFLINE_REPLAY_INDETERMINATE`) → text telling the person
    to open the patient's record and check whether it already happened. **No
    retry control at all.** PAC71.
  - **Expired diagnosis** → the visit it belonged to, and that the diagnosis
    must be re-entered. The text is gone from the device by plan 9 phase 4, so
    the row cannot offer to resend it. PAC72.
  - **Claim expired / held elsewhere** → which device holds it, and that this
    device's unsent capture for that session can no longer be replayed.
  - **Other 4xx** → the server's message, with *Try again* and *Discard*.
- Every decision posts through an existing endpoint — plan 5's registration with
  the override, or the patient-selection path already in the walk-in flow. This
  plan adds **no new mutating endpoint**. PAC74 is satisfied by those endpoints'
  existing audit rows plus one audit row for a discard.

### Phase 3: joining what cannot be joined automatically

- PD9's human step. When this device has an unsent consultation blocked because
  its patient was registered on **another** device, the review says so plainly
  and offers one action: *Find the patient* — a normal online directory search
  (the connection is back by now), then attach that `patientId` to the blocked
  consultation and let it send.
- The search is the existing `GET /staff/patients`; nothing is cached, nothing
  new is exposed. PD16 is unaffected because this happens **online**.
- If the staff member cannot identify the patient, the consultation stays
  blocked and is never guessed at. A blocked consultation is a visible open item
  for as long as it takes.

### Phase 4: accessibility and status

- Reuse plan 4's `offlineAction` status set, adding at most `BLOCKED` with an
  existing tone and an existing glyph (`clock` or `dash`). No new tone, no new
  glyph, no change to `client/src/styles.css`.
- Keyboard: the dialog is reachable from the banner, focus-trapped by the house
  dialog component, every choice a real `<button>`, and the frozen comparison
  readable in a logical tab order. The intent is that a review cannot be done
  only with a mouse. PAC75.

### Phase 5: documentation

- `docs/proposed-project.md`: the amended Installable Web Application paragraph
  (plan 4 phase 6 pastes the user's approved wording) gains the operational
  half: what each role can capture offline, that an outage ends in a review, and
  that paper slips are kept until the sync confirms.
- `docs/modules/opd-staff/modules.md` and
  `docs/modules/doctor-secretary/modules.md`: the offline capture and the review.
- `docs/modules/doctor/modules.md`: diagnosis capture only, and that nothing
  else in the doctor module works offline.
- Do **not** edit `docs/modules/admin/modules.md`. No administrator offline
  capability exists.

### Phase 6: tests

- `tests/e2e/offline-reconciliation.spec.js`, plus an integration suite for the
  read endpoints registered in both `package.json` files.

## Tasks and traceability

| Task | Depends on | Files/area | Acceptance criteria | Test/evidence |
| --- | --- | --- | --- | --- |
| T10.1 | plans 7, 9 | `offlineReconciliationService.js`, two read routes | PAC73 | integration: role scoping, no cross-doctor leakage |
| T10.2 | T10.1 | `OutageReviewDialog.jsx` | PAC68, PAC75 | e2e |
| T10.3 | plan 5 | duplicate row with the frozen comparison | PAC69, PAC74 | e2e: both choices, audit row written |
| T10.4 | plan 7 | blocked and indeterminate rows | PAC70, PAC71 | e2e: no retry control exists for either |
| T10.5 | plan 9 | expired-diagnosis row | PAC72 | e2e |
| T10.6 | T10.2 | the human join | PAC68 | e2e: search, attach, send |
| T10.7 | T10.2 | docs | PAC68 | the approved wording is present |

## Tests

- A mixed outage — two applied, one duplicate, one blocked, one indeterminate,
  one expired diagnosis — renders all five correctly → e2e
- The duplicate row offers no default choice, and *This is a different person*
  resends with `confirmedNewPerson: true` → e2e
- **No retry control exists** for an indeterminate row or a blocked row. Assert
  the absence, not just the presence of text → e2e
- An expired-diagnosis row names its visit and cannot resend → e2e
- A secretary cannot see another doctor's unapplied diagnoses → integration
- OPD staff see no patient details beyond the masked candidates the server
  already disclosed → integration
- The human join attaches a found patient and the consultation then sends → e2e
- Keyboard-only pass through every decision → e2e
- `client/src/styles.css` byte-identical → checksum in the report

## Out of scope

- Everything excluded in plan 1's table.
- Any **new** mutating endpoint. Every decision reuses an existing one.
- Auto-merging two patient records, and anything to do with reconciling two
  records that both carry clinical history — the unresolved open question in
  `docs/proposed-project.md` that `project.md` says not to invent an answer to.
  A record created offline has no history, which is why plan 5's duplicate case
  is tractable and this one is not.
- A new permission. Role plus module permission already bound these reads.
- Retrying an indeterminate replay. PD4 — the person verifies first.
- The three cash rows and the refund reporting → **plan 11 phase 5**. This plan
  orders them first and does not build them.
- Performing a refund. Plan 11 reports that one is owed; carrying it out is a
  separate decision and a separate route.
- Administrator surfaces and `docs/modules/admin/modules.md`.
- Reordering or correcting queue history after the fact. Plan 7 wrote what the
  device recorded; this review does not rewrite it.

## Acceptance

- Spec: PAC68-PAC75.
- Technical: no new mutating endpoint; no new permission; the duplicate
  comparison reuses the existing masked candidates and the
  `20261002-assisted-patient-account-setup` presentation; at most one new status
  value using an existing tone and glyph; `styles.css` byte-identical; no file
  over 500 lines; no new dependency.

## Verification

- Commands: `npm run lint`, `npm run build`, `npm run db:validate`,
  `npm run test`, `npm run test:e2e`.
- Manual: run the full outage scenario end to end — register offline on two
  devices, run consultations, reconnect, and work the review to empty. Then a
  keyboard-only pass.

## Expert skills to apply

- none. Only workflow `sdd-*` skills exist in `.agents/skills/`.

## Risks and stop points

- **This plan is what makes the whole feature honest.** If it is cut or
  weakened, every failure mode in plans 5-9 becomes a silent data loss. It
  should be the last thing dropped, not the first.
- **`20261002-assisted-patient-account-setup` owns the duplicate-comparison
  presentation** and its D6 work is unplanned. If that feature's record-link
  move into OPD Patients lands first, reuse its component; if not, follow its
  spec's AC10 wording and record in the report that the two will need
  reconciling later. Do not build a second, divergent comparison.
- **Role scoping of the read endpoints is a privacy boundary.** A secretary
  seeing another doctor's unapplied diagnoses would be a real leak. Test it
  directly rather than reasoning about it.
- **"No retry button" is a requirement, not a styling choice** for indeterminate
  rows. A future contributor will want to add one. Put the reason in a comment
  at the component.
- **The e2e suite needs Clerk keys and three signed-in roles**, which no agent
  in this repository has yet achieved for a personnel page. If it cannot run,
  say so plainly and do not claim the review is verified.
- Three failed review rounds: stop and ask the user.
