---
artifact: plan
schema: 1
feature: 20261016-patient-signup-registration
revision: 3
status: plan-approved
risk: high-risk
---

# Plan 2: Enter Patient details once before Clerk credentials

- Feature: `.agents/features/20261016-patient-signup-registration/spec.md`
- Implements spec revision 4, decisions D1-D8 and AC1-AC10.
- Depends on reviewed Plan 1 code in the `patient-signup` worktree.
- Status: plan-approved by the user's 2026-10-16 one-entry draft decision and direct requests for two columns and back navigation.
- Estimate: approximately 200-300 lines of diff. Split after the pre-account form if the diff approaches 400 lines.

## Goal

Public Patient signup follows the confirmed order: new/existing choice, full Patient information form, then Clerk username/email/password and verification. A 30-minute tab draft carries the details to an authenticated profile save, without re-entry. Staff invitations remain unchanged.

## Evidence

- `client/src/pages/auth/SignUpPage.jsx:64-159` currently shows the choice and then Clerk immediately.
- `client/src/pages/patient/PatientProfilePage.jsx:318-421` contains the current Patient fields and authenticated save flow.
- `client/src/components/common/FormField.jsx:1-26` supplies accessible labels and inline errors.
- `server/src/common/validators/patientSchemas.js:13-38` defines the authoritative field limits and allowed values.
- `client/src/utils/patientSignupChoice.js:1-16` stores only the new/old choice.
- `client/src/App.jsx:71-72` separates public `/signup/*` from `/signup/continue`.
- `docs/proposed-project.md:21` currently describes Clerk identity before Patient information and needs to reflect the user-approved presentation order while keeping verified account creation.
- Historical `SignUpPage.jsx` at `3d9d7ba` displayed Patient details before account credentials; its local-password submission must not be reused.

## Phase 1: Pre-account Patient form

- In `SignUpPage.jsx`, insert a Patient-information step after the public choice and before the Clerk component. Show first, middle, and last names; suffix; contact; gender; birth date; address; city; province; postal code; priority lane; and the current existing-hospital visit fields only for the existing choice. Exclude the verified email, username, password, and hospital record IDs.
- Reuse the current form field presentation where practical. Validate required fields and limits locally in line with `updatePatientProfileSchema`; do not call any API. Explain the post-verification save beside the form.
- On successful validation, hold demographics and choice in tab-scoped session storage with a 30-minute expiry. Keep the current form fields in memory when navigating back to change type, but discard the stored draft until the person validates and continues again. Clear the draft and choice on sign-in, sign-out, expiry, or successful save. Do not add demographics to local storage, Clerk metadata, URLs, logs, or analytics.
- Show Patient fields in two columns above the mobile breakpoint and one on phones. Provide a back path from account setup and the patient-type choice that preserves entered personal fields while this tab remains open.
- If Clerk is unconfigured, show the existing configuration error before any personal-information inputs. Preserve keyboard access and mobile layout.

## Phase 2: Verified completion and staff boundary

- Extend the Clerk sync response with an account-created indicator and bind the draft only when that verified sync actually creates a new incomplete Patient account. Keep a previously bound draft on retries for the same account. `/patient/profile` automatically saves once through the existing reverification-aware endpoint. On a failed save or possible match, keep an editable form prefilled from the draft; on a lost or expired draft, use the existing manual setup form. Never apply a draft to personnel, an existing account, or a complete Patient account.
- Keep the profile gate, server duplicate-match guard, and staff claim review. Do not create an e-OPD Patient record from the pre-account form.
- Keep `/signup/continue` outside the public choice and Patient form. Do not change Administrator account creation or personnel MFA.

## Phase 3: Proof and project documentation

- Update `tests/e2e/auth-smoke.spec.js`: both Patient choices lead to the personal form before Clerk; invalid required fields block progression; a valid fictional entry reaches Clerk; demographics appear only in tab storage, expire in 30 minutes, and are absent from URL and preverification requests; `/signup/` behaves the same; `/signup/continue` bypasses the form; sign-in clears the unfinished draft. Test account binding and save fallback with an isolated harness where possible.
- Check the authenticated profile code path and state honestly whether a fresh verified-account walkthrough was run. Do not claim that an unconfigured Clerk test proves verification or profile save.
- Update the signup description in `docs/proposed-project.md` to record the presentation order, tab-only temporary draft, authenticated save after verification, and unchanged Clerk ownership.

## Traceability

| Task | Files | AC | Evidence |
| --- | --- | --- | --- |
| T2.1 | `SignUpPage.jsx`, Patient form, auth layout, and draft helper | AC1, AC2, AC7-AC10 | Focused public signup browser checks, layout and back-path tests, storage/network inspection. |
| T2.2 | `PatientProfilePage.jsx`, Clerk sync service, auth cleanup | AC3, AC4, AC5, AC7 | Bound-draft tests and verified-account walkthrough if safe configured fixtures exist. |
| T2.3 | `tests/e2e/auth-smoke.spec.js`, `docs/proposed-project.md` | AC6 and documentation | Invitation path and auth browser checks; diff review. |

## Out of scope

- Local password signup, automatic hospital-record linking, new database fields, schema migrations, and any pre-verification Patient record or demographic draft outside this browser tab.
- Changes to staff account creation, invitations, roles, or MFA.
- Diagnosing unrelated intermittent Clerk/server errors.

## Verification

- Before editing, inspect `git status` and stop on any target file changed by another actor.
- Run `git diff --check`, `npm run lint`, `npm run build`, and `npm run db:validate` with a non-connecting placeholder URL if this worktree lacks DATABASE_URL.
- Run focused Playwright auth checks against this worktree on an isolated port; do not reuse the primary checkout's 5173 server.
- Run `npm run test` only with an isolated test database. Record any skipped operational sign-up or staff invitation check explicitly.
- Require an independent reviewer for the real diff and spec revision 4. No commit, push, or hosted write is in this plan.

## Risks and stop points

- An unfinished draft contains sensitive details; keep it tab-scoped, short-lived, and bound to the verified Patient before saving.
- Do not include unsupported historical fields in the pre-account form or bypass the current server validation.
- If Clerk requires a route that unexpectedly remounts the public form, keep invitation continuation outside the Patient gate and verify before changing routes.
