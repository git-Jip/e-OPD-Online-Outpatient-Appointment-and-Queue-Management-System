# Action plan: assisted patient account setup

Nine phases, in order. Tick as you go. Each phase says what "done" means, so you
can stop at any boundary and pick up later without re-reading this conversation.

This feature is **high-risk** (authentication and patient-record ownership).
Read `design.md` alongside the plan in every implementation session. Do not
collapse the review phases — independent review is part of the control.

---

## What this builds, and what it does not

**Builds:** staff offer online access during walk-in registration, collect an
email, Clerk sends an invitation, the patient activates it themselves and ends
up with their own account.

**Does not build:**

- **Linking that account to the counter record.** Unchanged: the patient asks,
  staff check a physical ID in person, staff approve. That is D5 and it already
  works.
- **D6 and AC10-AC13, AC15** — moving record-link review into OPD Patients.
  Its own plan, after the Patients page settles.
- **Staff pre-filing a claim at the counter.** Considered 2026-10-03 and found
  unbuildable without a schema change: `PatientRecordClaim.claimantUserId` is
  non-nullable with a foreign key to `User`, and at invitation time no such user
  exists. Recorded as a spec follow-up.

## The rule the whole design rests on

The patient's real email is handed to Clerk and **never written to any local
row**. `authService.js:367-377` refuses to link a Clerk identity to a
`STAFF_REGISTERED` user with no `firebaseUid`, and its comment describes the
silent account takeover that storing a real email at the counter would open.

**If implementation ever seems to need that guard relaxed, stop and ask.**

---

## Phase 0 — Preconditions. No code.

- [ ] **0.1** `feat/patient-directory-archive` is merged into `main`.
      Both features reshape OPD Patients, and building them together is what the
      one-feature-per-file rule prevents.

      ```bash
      git log --oneline main | head -5
      ```

- [ ] **0.2** That feature's manual verification is done —
      `.agents/features/20261002-patient-directory-archive/manual-verification.md`.
      Merging it unverified moves the risk here rather than removing it.
- [ ] **0.3** You have Clerk keys for a development instance, and know whether
      `NODE_ENV` is `test`. Phase 7 cannot run without real keys.

**Done when:** `main` contains the archive feature and you have working Clerk
credentials.

---

## Phase 1 — Plan 1, server side

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261002-assisted-patient-account-setup/plan-1-walk-in-invitation-server.md
```

Its four internal phases, in order:

- [ ] **1.1** Accept the fields — `invitePatient` and `inviteEmail` on
      `walkInVisitBaseSchema`, with a refinement rejecting opt-in without an
      address. The doctor-secretary schema must **reject** both.
- [ ] **1.2** Send the invitation — a helper that returns rather than throws,
      skips cleanly when `clerkEnv.isConfigured` is false, and does **not** set
      `publicMetadata.eopdRole`.
- [ ] **1.3** Call it **after** the transaction commits, beside the existing
      `triggerSmsDispatch()`. Audit the send. Return `invitationSent`.
- [ ] **1.4** Integration tests — seven behaviours listed in the plan.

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

- the patient's email appears in **no** local table — grep the diff for it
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

**Done when:** committed by explicit path, on its own branch, pushed as a PR.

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
      invitation is information, not an error — the visit succeeded.
- [ ] **4.3** Absent from the DOM for doctor secretaries, not disabled.

**Watch:** `WalkInRegistrationPage.jsx` is **790 lines already**, over the 500
limit before this adds anything. Extract rather than grow it.

**Done when:** `npm run lint` and `npm run build` pass.

---

## Phase 5 — Review plan 2

New session:

```text
/sdd-review .agents/features/20261002-assisted-patient-account-setup/plan-2-walk-in-invitation-ui.md
```

There is **no client test runner** and the plan forbids adding one, so this
review is reading plus manual checks. The archive feature shipped a
presentation bug three green runs could not see — a message rendered under a
modal scrim — so treat the manual list as the control.

**Done when:** verdict `pass`.

---

## Phase 6 — Ship plan 2

```text
/sdd-ship .agents/features/20261002-assisted-patient-account-setup/plan-2-walk-in-invitation-ui.md
```

---

## Phase 7 — The manual check only a human can do

**No suite can reach this.** Under `NODE_ENV=test`, `clerkEnv.isConfigured` is
false and no invitation is ever sent, so the tests prove wiring and validation
and nothing about delivery or activation. This phase is the only evidence AC4
will ever have.

Against a real Clerk instance, signed in as OPD staff:

- [ ] **7.1** Register a walk-in with the box **unticked**. Nothing changes; no
      email.
- [ ] **7.2** Register one with it ticked and a real address you control. The
      queue number is issued as normal.
- [ ] **7.3** The email arrives. Follow the link.
- [ ] **7.4** Clerk asks for a username, a password and consent. Confirm **no
      part of e-OPD ever showed or set that password**.
- [ ] **7.5** Complete it. The new account signs in and has **no visit
      history**.
- [ ] **7.6** The counter record is still listed separately in OPD Patients.
- [ ] **7.7** The existing claim flow can still link the two.
- [ ] **7.8** As a doctor secretary, the invite control is **not in the DOM**.
- [ ] **7.9** Keyboard only: tab to the checkbox, toggle it, tab to the field.

**Done when:** all nine hold. If 7.4 fails, stop — that is D2 broken.

---

## Phase 8 — What you learn from using it

- [ ] **8.1** Do patients get stranded between activating and linking? If staff
      report it, that is the evidence for reopening pre-filing through
      `/sdd-specify` — and the schema question it needs.
- [ ] **8.2** Do staff want to resend an invitation? Deliberately not built. If
      it is wanted, it needs rate limiting: an unthrottled resend on a
      patient-facing address is an email-bombing vector.
- [ ] **8.3** Plan D6 — moving record-link review into OPD Patients — once the
      Patients page has settled.

---

## If you only remember three things

1. **Phase 0 gates everything.** Do not start while the archive feature is
   unmerged.
2. **The email never touches a local row.** That is the whole safety argument.
3. **Phase 7 is not optional.** It is the only proof that staff never learn a
   patient's password, which is the decision this feature exists to honour.
