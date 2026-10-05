# Action plan: assisted patient account setup

Eleven phases, in order. Tick as you go. Each phase says what "done" means, so you
can stop at any boundary and pick up later without re-reading this conversation.

This feature is **high-risk** (authentication and patient-record ownership).
Read `design.md` alongside the plan in every implementation session. Do not
collapse the review phases — independent review is part of the control.

---

## What this builds, and what it does not

**Builds:** staff offer online access during walk-in registration for a new or
selected existing active claimable counter record, request a Clerk invitation, and the patient
activates a separate account. Record-link review and possible-duplicate
follow-up move into OPD Patients under Plan 3.

**Does not build:**

- **Linking that account to the counter record.** Unchanged: the patient asks,
  staff check a physical ID in person, staff approve. That is D5 and it already
  works.
- Automatic linking of the invited account to the counter record. The patient
  still requests a claim and OPD staff approve only after in-person ID review.
- **Staff pre-filing a claim at the counter.** Considered 2026-10-03 and found
  unbuildable without a schema change: `PatientRecordClaim.claimantUserId` is
  non-nullable with a foreign key to `User`, and at invitation time no such user
  exists. Recorded as a spec follow-up.

## The rule the whole design rests on

The invitation address is handed to Clerk and **not written to the counter
record, audit or another invitation-time local record or log**. After the
patient owns a separate online account, normal sign-up may store that account's
verified email on its own `User` row. `authService.js:367-377` refuses to link
a Clerk identity to an unclaimed counter shell by email alone.

**If implementation ever seems to need that guard relaxed, stop and ask.**

---

## Phase 0 — Preconditions. No code.

- [x] **0.1** The patient-directory archive is in `origin/main` as of
      2026-10-05. The local `main` ref may be stale; compare against remote
      main or fetch it before relying on a local log.
      Both features reshape OPD Patients, and building them together is what the
      one-feature-per-file rule prevents.

      ```text
      git log --oneline origin/main -5
      ```

- [ ] **0.2** That feature's manual verification is done —
      `.agents/features/20261002-patient-directory-archive/manual-verification.md`.
      As of 2026-10-05, all 39 checklist items are still unchecked. Merging
      it unverified moves the risk here rather than removing it. This gates
      Plan 3's Patients UI move; it does not block Plan 1's isolated server
      invitation slice.
- [ ] **0.3** You have Clerk keys for a development instance, and know whether
      `NODE_ENV` is `test`. Configured-looking keys exist in the primary
      checkout, but not in this feature worktree; a live development Clerk
      flow has not been verified. This gates Phase 5, not Plan 1's no-network
      tests. Never put keys in Git.
- [x] **0.4** Spec revision 3 is approved and the revised Plan 1 is approved
      before Phase 1. Plans 2-3 also need approval before their implementation.
      The user's 2026-10-05 D9 and D1 eligibility decisions are recorded in
      the spec; the user approved revised Plans 1-3 on 2026-10-05.

**Done for starting Phase 1 when:** the email rule and full AC coverage are
consistent, Plan 1 is approved, and the archive/manual and Clerk/live limits
are assigned to their dependent phases. The full feature remains open until
those later checks are actually done.

---

## Phase 1 — Plan 1, server side

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261002-assisted-patient-account-setup/plan-1-walk-in-invitation-server.md
```

Its four internal phases, in order:

- [ ] **1.1** Accept the fields — `invitePatient` and `inviteEmail` only on the
      OPD staff schema, with a refinement rejecting opt-in without an address.
      The doctor-secretary schema must **reject** both, including an explicitly
      sent `false`, rather than silently stripping them.
- [ ] **1.2** Send the invitation — a helper that returns rather than throws,
      skips cleanly when `clerkEnv.isConfigured` is false, and does **not** set
      `publicMetadata.eopdRole`. Do not expose existing-account errors.
- [ ] **1.3** Call it **after** the transaction commits, beside the existing
      `triggerSmsDispatch()`. Check selected existing records satisfy the
      claimable counter-shell predicate, including account origin and status;
      pass a trusted client origin, audit safe outcomes without an address,
      and return `invitationSent` with the documented meaning.
- [ ] **1.4** Integration and mocked-Clerk tests, including linked and legacy
      self-signup/null-ID ineligibility, generic failure, audit content, slow
      response, and pre-link denial across visits, queue, payments, documents
      and notifications for an activated separate account.

**Done when:** `npm run lint`, `npm run db:validate`, `npm run build` and
`npm run test` all pass with **real output recorded**, and `git diff` shows no
change to `schema.prisma` and no new migration.

---

## Phase 2 — Review plan 1

In a **new session**, not this one:

```text
/sdd-review .agents/features/20261002-assisted-patient-account-setup/plan-1-walk-in-invitation-server.md
```

Ask the reviewer to check specifically:

- the invitation address appears in no counter, audit or invitation-time local
  record or log; a later verified online account may store its own email
- an activated but unlinked account cannot access the counter record's visits,
  queue, payments, documents or notifications, even with a pending claim
- `authService.js:367-377` is untouched
- a failed or skipped invitation cannot fail a walk-in
- the response does not disclose whether an address already has an account

**Done when:** the verdict is `pass`. On `changes-requested`, fix and re-review
before going on.

---

## Phase 3 — Ship plan 1

```text
/sdd-ship .agents/features/20261002-assisted-patient-account-setup/plan-1-walk-in-invitation-server.md
```

**Done when:** the passed plan is committed by explicit path after the user asks
to ship it. Do not push or open a PR without a request in that session.

---

## Phase 4 — Plan 2, the form

Only after phase 3.

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261002-assisted-patient-account-setup/plan-2-walk-in-invitation-ui.md
```

Its three internal phases:

- [ ] **4.1** The opt-in checkbox and conditional email field, with the helper
      text saying the patient chooses their own password and staff will not see
      it. **That sentence is the feature, not decoration** — it is how D2
      reaches the person it protects.
- [ ] **4.2** Send the fields; report what happened in one line. A failed
      invitation is information, not an error — the visit succeeded. Do not
      claim inbox delivery or echo the address after the form resets.
- [ ] **4.3** Absent from the DOM for doctor secretaries, not disabled.
- [ ] **4.4** New and selected existing active claimable counter records can opt
      in; linked and legacy self-signup/null-ID records cannot. Preserve the
      server-derived invitation-eligibility flag through both search paths.

**Watch:** `WalkInRegistrationPage.jsx` is **790 lines already**, over the 500
limit before this adds anything. Extract rather than grow it.

**Done when:** `npm run lint` and `npm run build` pass.

---

## Phase 5 — Live invitation and activation check

No test under `NODE_ENV=test` can send a real invitation. Against a development
Clerk instance and an address the tester controls, signed in as OPD staff:

- [ ] **5.1** Register without opt-in. The visit and queue work unchanged.
- [ ] **5.2** Register a new walk-in with opt-in. The queue number is saved even
      if the invitation service is unavailable.
- [ ] **5.3** Receive and follow a valid link. Clerk proves mailbox control by
      possession of that link; do not assume it asks for a second email code.
- [ ] **5.4** Confirm patient-owned username, password and legal consent in
      the configured Clerk instance. Staff never see or set the password.
- [ ] **5.5** Sign in. The new online account is separate from the counter
      record; before and during a pending claim, counter visits, queue,
      payments, documents and notifications remain inaccessible.
- [ ] **5.6** Select an existing active claimable counter record and test
      opt-in; linked and legacy self-signup/null-ID records are ineligible.
      Permitted visits still register.
- [ ] **5.7** As a doctor secretary, confirm the control is absent from the DOM.
      Check the checkbox and email field by keyboard as OPD staff.

**Done when:** actual results are recorded for all seven checks. A Clerk API
success alone is not proof of inbox delivery or AC4. If this environment is
unavailable, record the limit and keep Plan 2 awaiting its final review.

---

## Phase 6 — Review plan 2

In a fresh reviewer session:

```text
/sdd-review .agents/features/20261002-assisted-patient-account-setup/plan-2-walk-in-invitation-ui.md
```

Run focused Playwright checks where authenticated test access is available and
read the Phase 5 evidence. Review both staff and doctor-secretary surfaces,
linked-record eligibility, feedback wording and the account-separation result.

**Done when:** independent verdict `pass`, including AC4 live evidence.

---

## Phase 7 — Ship plan 2

```text
/sdd-ship .agents/features/20261002-assisted-patient-account-setup/plan-2-walk-in-invitation-ui.md
```

Commit or push only when the user asks in that session.

---

## Phase 8 — Plan 3, record links inside Patients

```text
/sdd-implement .agents/features/20261002-assisted-patient-account-setup/plan-3-record-links-in-patients.md
```

- [ ] **8.1** Reuse the existing record-claim and duplicate view inside OPD
      Patients. Preserve the Patients directory for staff without review
      permission.
- [ ] **8.2** Verify pending requests, frozen submitted fields, current account
      email, review note, notifications, strict MFA, audit and duplicate flags.
- [ ] **8.3** Only after the replacement works, redirect the old route and
      remove the separate Record links navigation item.
- [ ] **8.4** Align the scope and role module documents with the verified UI.

**Done when:** checks and manual evidence in Plan 3 are recorded without a
schema migration or weakened server permission.

---

## Phase 9 — Review plan 3

In a fresh reviewer session:

```text
/sdd-review .agents/features/20261002-assisted-patient-account-setup/plan-3-record-links-in-patients.md
```

**Done when:** independent verdict `pass` after pending-request, permission,
MFA and old-link checks. Keep the old entry if the replacement is incomplete.

---

## Phase 10 — Ship and close the feature

```text
/sdd-ship .agents/features/20261002-assisted-patient-account-setup/plan-3-record-links-in-patients.md
```

Commit or push only when the user asks in that session. Mark the full feature
done only when Plans 1-3 have passed independent review and the live Clerk,
archive and record-link manual evidence is recorded.

---

## If you only remember three things

1. **Phase 0 is open for Plan 1 until its revision is approved.** Archive
   manual checks gate Plan 3; live Clerk setup gates Phase 5.
2. **Never persist the invitation address** on the counter record, audit or
   another invitation-time local record; a later online account stores its own
   verified email.
3. **Do not call the feature finished after Plan 2.** The approved spec also
   requires moving record-link review into Patients under Plan 3.
