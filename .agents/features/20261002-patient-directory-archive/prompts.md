# Prompts: Archive a patient from the patient directory

## Current work (spec revision 5, 2026-10-03)

Review 4 round 2 requested more changes. Plans 1-4 and the older status notes
below are historical; their accepted residual race and audit-after-commit
claims are superseded by spec revision 5 and `design.md`. Plans 5-9 were
approved by the user on 2026-10-03. Implement and independently review them in order:

```text
/sdd-implement .agents/features/20261002-patient-directory-archive/plan-5-archive-transaction-and-scope.md
/sdd-review .agents/features/20261002-patient-directory-archive/plan-5-archive-transaction-and-scope.md
/sdd-implement .agents/features/20261002-patient-directory-archive/plan-6-active-visit-restoration.md
/sdd-review .agents/features/20261002-patient-directory-archive/plan-6-active-visit-restoration.md
/sdd-implement .agents/features/20261002-patient-directory-archive/plan-7-bill-restoration.md
/sdd-review .agents/features/20261002-patient-directory-archive/plan-7-bill-restoration.md
/sdd-implement .agents/features/20261002-patient-directory-archive/plan-8-race-proof.md
/sdd-review .agents/features/20261002-patient-directory-archive/plan-8-race-proof.md
/sdd-implement .agents/features/20261002-patient-directory-archive/plan-9-admin-archive-pages.md
/sdd-review .agents/features/20261002-patient-directory-archive/plan-9-admin-archive-pages.md
```

Run each review in a separate session or with a fresh reviewer agent, and do
not start the next implementation until the preceding review passes. Plan 9
can follow plan 5 independently of plans 6-8, but must pass before this feature
is considered complete. No plan 5-9 application change has been implemented.

## Where this feature actually stands (2026-10-02)

All three plans are **implemented**. None are shipped. Nothing is committed.
The blocks further down describe the original build sequence and are kept for
reference; **the live work is the fix round below.**

| Plan | Built | Reviewed | Outcome |
| --- | --- | --- | --- |
| 1 | yes | review in progress | - |
| 2 | yes | yes | `changes-requested`, see `review-2-...md` |
| 3 | yes | review in progress (first attempt stalled and was re-run) | - |

**The spec is at revision 2 and plan 2 is at revision 2.** Review 2 found that
`listArchives()` filters to `entityType: "USER"`, so spec r1 D11 and plan 1 r1
rested on a false premise and AC13 was unreachable. The user chose to drop the
filter. Spec r2 revises D11, rewrites AC13 and adds AC14; plan 2 r2 pulls
`listArchives()` into scope and adds tasks T2.8 and T2.9. Read both change logs
before touching this feature.

### Where it stands after review 4

Plan 4 shipped all six phases, review 4 returned `changes-requested` (1 major,
8 minor), and a second fix round answered every one of them. Spec is at
**revision 3**. Nothing is committed.

What still needs a human, not a session:

- **The whole UI.** Work down `manual-verification.md`. No signed-in session
  has ever seen the extracted modal and row, the Archived filter, the in-dialog
  error block, or a patient row on the administrator Archives page.
- **AC11.** `requireReverification` no-ops under `NODE_ENV=test`, so no suite
  in this repository can prove it. Needs real Clerk with strict MFA.
- **Five `requireReverification` removals** in `doctorModuleRoutes.js`. They
  match ADR 0001 exactly and belong to `20261002-payment-release-reverification`
  on the evidence, but the git index predates everything so it cannot be proved.

Then re-review, then `/sdd-ship` plan by plan.

```text
/sdd-review .agents/features/20261002-patient-directory-archive/plan-4-review-fixes.md
```

### The fix round — plan 4

All three reviews returned `changes-requested`. The fix work is planned as
`plan-4-review-fixes.md`, in six phases. **Review after each phase**, not once
at the end.

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261002-patient-directory-archive/plan-4-review-fixes.md
```

Then, in a new session, after each phase:

```text
/sdd-review .agents/features/20261002-patient-directory-archive/plan-4-review-fixes.md
```

Phase order: 1 file splits (pure move) -> 2 archive race -> 3 admin Archives
-> 4 refusal visibility -> 5 test gaps -> 6 accuracy. Phase 5 depends on 1-4.

#### The findings plan 4 closes

Run after the plan 1 and plan 3 reviews land, so one round covers every finding:

```text
/sdd-implement .agents/features/20261002-patient-directory-archive/plan-2-return-visit-and-admin-archives.md
```

Known work already on the list, before those two reviews add to it:

- **F1** (major) — drop the `USER` filter in `listArchives()`; have the restore
  test take the archive id from `GET /admin/archives`, not from Prisma. That
  shortcut is why the original test passed while the feature was broken.
- **F2** (major) — no test covers the self-booking half of AC10, which is the
  line plan 2 itself called the riskiest in the feature.
- **F3, F4** — assert the restore in both directories; assert the admin restore
  writes `PATIENT_RESTORED` with `automatic: false`.
- **F5 / AC14** — five places still say "user account" for any archive type.
- **F7** — the idempotency comment in `walkInService.js` cites a retry loop that
  function does not have, and `impl-2`'s reasoning about retries is backwards.
- **F8** — the test chain runs 17 suites, not the 18 `impl-1` and `impl-2` claim.
- **File size** — `PatientDirectoryPage.jsx` is 761 lines against the 500-line
  hard limit in `project.md`. Plan 3's own Acceptance required extracting the
  archived row into its own component; it was not done.

After the fix round, re-review every plan whose files it touched. Do not ship
any plan until its review passes.

Paste one block per new session, in order. Run the doctor before implementation.
Each step starts only after the previous one is reviewed and shipped.

This feature is **high-risk** (authorization policy and patient-record
visibility). Do not use the all-in-one shortcut at the bottom of this file.

Read `design.md` alongside the plan in every implementation session.

## Plan 1: Archive state, guards, and directory filtering

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261002-patient-directory-archive/plan-1-archive-state-and-directory-filtering.md
```

Then in a new session:

```text
/sdd-review .agents/features/20261002-patient-directory-archive/plan-1-archive-state-and-directory-filtering.md
```

After a pass:

```text
/sdd-ship .agents/features/20261002-patient-directory-archive/plan-1-archive-state-and-directory-filtering.md
```

## Plan 2: Return-visit restore and administrator Archives compatibility

Start only after Plan 1 has shipped. This plan edits the booking transaction and
live administrator code.

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261002-patient-directory-archive/plan-2-return-visit-and-admin-archives.md
```

Then in a new session:

```text
/sdd-review .agents/features/20261002-patient-directory-archive/plan-2-return-visit-and-admin-archives.md
```

After a pass:

```text
/sdd-ship .agents/features/20261002-patient-directory-archive/plan-2-return-visit-and-admin-archives.md
```

## Plan 3: Archived filter and archive/restore controls in the directory

Start only after Plan 1 has shipped. Ship Plan 2 first as well, so the feature is
never live with a patient who can be archived but cannot return on a visit.

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261002-patient-directory-archive/plan-3-directory-controls.md
```

Then in a new session:

```text
/sdd-review .agents/features/20261002-patient-directory-archive/plan-3-directory-controls.md
```

After a pass:

```text
/sdd-ship .agents/features/20261002-patient-directory-archive/plan-3-directory-controls.md
```

## After all three plans

Plan 3 must ship before `20261002-assisted-patient-account-setup` is planned.
Both reshape the OPD Patients surface, and this repository works one feature at
a time per file. Then:

```text
/sdd-plan .agents/features/20261002-assisted-patient-account-setup/spec.md
```

## All in one session (optional)

Do not use this shortcut for High-risk work or for changes to the SDD kit
itself. Independent review is part of the control, not an optional speed mode.
This feature is High-risk, so the shortcut does not apply to it.
