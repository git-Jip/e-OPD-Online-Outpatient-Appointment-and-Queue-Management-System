---
artifact: review
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: pass
risk: high-risk
---

# Review 8: Archive race proof

- Plan: `plan-8-race-proof.md`, approved for spec revision 5.
- Implementation: `impl-8-race-proof.md`.
- Reviewer: independent reviewer agent; I made no implementation or test changes.
- Verdict: **pass** for Plan 8 and AC16.

## Scope and evidence

I read spec r5, the approved plan, implementation report, Plan 5 review, relevant project rules and accepted payment reverification ADR. I inspected the new race suite in full, the staff fixture diff, the lock helper, and the real combined worktree diff at `dd8a0f5`. The new race suite is untracked in this dirty branch and was read directly; there is no isolated Plan 8 commit.

| Criterion or task | Result | Evidence |
| --- | --- | --- |
| AC16 / D13 | Met | `patient-directory-race-flow.test.js:176-249` forces both commit orders for check-in, queue assignment, walk-in queue entry, and posted `UNPAID` bill. The activity-first cases wait until archive is blocked on the shared User lock, then assert the D9 conflict with no archive/audit marker. The archive-first cases hold a prior Archive row while the archiver owns the User lock, then assert one automatic restore and active work after both commits. |
| T8.1 two-order barriers | Met | Explicit deferred barriers plus observed PostgreSQL lock state (`patient-directory-race-flow.test.js:20-54,176-249`) determine the order; the assertion does not depend on arbitrary sleep duration. The suite checks active visit or posted bill, archive state, and audit count (`:132-174`). |
| T8.2 stale Serializable and waited READ COMMITTED | Met | `patient-directory-active-visit-flow.test.js:129-184` proves a pre-archive Serializable snapshot retries and restores. The activity-first bill case in the race suite holds the User lock while archive waits, then checks the post-wait `UNPAID` guard conflict (`patient-directory-race-flow.test.js:176-204`). Archive itself uses READ COMMITTED and a value-preserving User marker (`patientArchiveService.js:132-140,229`). |
| T8.3 full-suite fixture | Met | `staff-flow.test.js:541-590` keeps a waiting queue row while asserting PAUSED, then removes it. This removes the wall-clock dependence without changing production queue closure. The full server suite subsequently passed. |

## Checks

| Check | Result |
| --- | --- |
| `npm --prefix server run test:directory-race` | I ran it: passed, exit 0, all eight interleavings. The `pg` query deprecation warning did not fail the suite. |
| `npm --prefix server run test:directory-active` | I ran it: passed, exit 0, including the stale-snapshot retry. |
| `npm run lint`, `npm run build`, `npm run db:validate` | I ran each: passed, exit 0. |
| `git -c core.autocrlf=false diff --check` on affected tracked files | I ran it: passed. |
| Full `npm run check` | Coordinating agent ran it after the fixture repair in this same worktree: exit 0, all server suites and Playwright 8 passed. I did not run the full chain myself. |

The walk-in and bill interleavings call the production restore/lock helper and then make direct database writes inside that transaction; they prove the shared protocol. Separate `patient-directory-active-visit-flow.test.js` cases exercise the real walk-in, secretary bill, checkout, and cash paths, and the QR suite exercises QR posting. I found no blocker, major, or minor issue in this bounded proof. Signed-in UI and Clerk reverification remain unverified operational checks.
