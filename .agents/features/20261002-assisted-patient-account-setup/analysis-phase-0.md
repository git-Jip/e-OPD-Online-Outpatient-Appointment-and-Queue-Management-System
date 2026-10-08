# Phase 0 analysis — assisted patient account setup

- Date: 2026-10-05
- Contract: spec revision 3, approved decisions D1-D9 and AC1-AC17
- Scope: planning correction and readiness only; no application code, database,
  commit or push
- Result: user approved revised Plans 1-3 on 2026-10-05; Phase 1 is eligible
  to start in a later implementation turn

## Findings resolved in the revised artifacts

| Severity | Finding | Resolution |
| --- | --- | --- |
| Blocker | The earlier design barred the real invitation email from local records but also placed it in an audit row. | Spec D9/AC17 now permits sending the address to Clerk and storing it later only on the patient-owned online account after verified signup. Design and Plan 1 prohibit it in the counter record, invitation audit and logs. The user decided this on 2026-10-05. |
| Major | A selected legacy `SELF_SIGNUP` patient can have a null `firebaseUid` but cannot use the planned record-claim path. | The user decided on 2026-10-05 to limit invitations to new walk-ins and active, unlinked counter-created records. Spec D1/AC1 and Plans 1-2 now use the existing claimable-shell predicate, with a server check and tests for legacy null-ID records. Permitted visits still register. |
| Major | The initial AC6 mapping checked only that the invitation created no claim or identity link; it did not prove that an activated account cannot read counter data. | Plan 1 now requires patient-route integration evidence for visits, queue, posted payments, medical requests/documents and notifications before and during a pending claim. Plan 2 adds a live signed-in check where available. |
| Major | The two original plans omitted the approved move of Record links into Patients (D6-D8, AC7-AC16). | Plan 3 now owns that move and the preserved permission, strict reverification, pending claims, audit, notifications and duplicate safeguards. |
| Major | Invitation behavior could leak account existence or delay staff confirmation indefinitely. | Plan 1 requires generic Clerk errors, safe audit fields, a bounded five-second staff-facing wait with an honest uncertain outcome, and no automatic retry. |
| Minor | Task tables duplicated AC2/AC3 ownership between Plans 1 and 2. | Plan 2 retains useful UI regression checks without assigning those ACs a second plan owner. |

## Coverage and sequencing

- Plan 1 owns AC2, AC3, AC5, AC6 and AC17: staff-only server invitation,
  non-interference, privacy and pre-link access checks.
- Plan 2 owns AC1 and AC4: optional staff form and real patient activation.
- Plan 3 owns AC7-AC16: record-link review inside Patients and existing
  safeguards.
- The patient-directory archive is already in `origin/main`. Its
  `manual-verification.md` had 39 unchecked items on 2026-10-05. Those checks
  gate the Plan 3 Patients UI move, not Plan 1's isolated server slice.
- A configured development Clerk flow is unverified in this worktree. A live
  emailed invitation, patient-owned signup and pre-link access check gate
  Plan 2's final review. Mocked/no-network checks can validate Plan 1.
- User approval of revised Plans 1-3 was required before implementation under
  `AGENTS.md` and `.agents/rules/sdd-workflow.md`. The user approved all three
  against spec revision 3 on 2026-10-05. Phase 0 does not start Phase 1.

## Verification run this session

- `git status --short` was run before edits. Only this feature's planning
  artifacts and its row in `tasks.md` were edited. The unrelated untracked
  patient-question feature was preserved.
- `git diff --check`: exit 0. Git printed CRLF normalization notices for two
  tracked Markdown files; no whitespace error.
- `pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path . -Feature
  20261002-assisted-patient-account-setup`: 0 warnings, 2 failures. The
  failures are the pre-existing `<!--` placeholder in
  `.agents/rules/project.md` and missing `.claude/skills/document-module`
  mirror. Both are present on `origin/main`; this feature did not introduce
  them. The doctor command did **not** pass.
- No lint, build, integration test, live Clerk flow or signed-in UI check was
  run for this docs-only phase. Those checks belong to their implementation
  and review phases.

## Remaining gates

1. Before Plan 2 review, run and record the live development Clerk checks.
2. Before Plan 3 implementation, finish and record the archive's protected UI
   and strict-MFA manual checklist.
3. Keep the two unrelated doctor failures visible; resolve them in their own
   scope if a clean repository-wide doctor result is required.
