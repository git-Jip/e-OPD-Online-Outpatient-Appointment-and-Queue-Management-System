---
artifact: plan
schema: 1
feature: 20261023-online-only-cleanup
revision: 1
status: plan-approved
risk: high-risk
---

# Plan 1: Retire current outage operation and verify online behavior

- Feature: `.agents/features/20261023-online-only-cleanup/spec.md`, revision 1.
- Implements: D1-D7; AC1-AC8.
- Execution authority: user "okay proceed" following the complete cleanup boundary; this document records the already-authorized bounded work, not a separately reviewed design or release approval.
- Depends on: none; prior LAN work is superseded by the user's removal instruction.
- Diff exception: mechanical removal of feature-only directories necessarily exceeds 400 lines. Review the retained logic/migration independently of deleted files. Finish all phases as explicitly requested; do not leave a broken intermediate application.

## Goal and evidence

One online runtime with existing business policies, installation, and a connection screen. Evidence is recorded in the spec and the checked source entry points. The old feature remains in Git and historical specs rather than runnable code.

## Phases and traceability

| Task | Depends on | Work | Acceptance | Proof |
| --- | --- | --- | --- | --- |
| T1.1 | none | Remove local bootstrap/screens and feature-only server/shared/config/test/tooling; keep terminal endpoint compatibility. | AC1, AC2, AC3, AC8 | Source scan, terminal API and PWA browser tests. |
| T1.2 | T1.1 | Restore direct Prisma and service exports; unwrap gateway/restore hooks without altering canonical validation. | AC4 | Auth, payment, queue/diagnosis, staff/admin/backup regression checks. |
| T1.3 | none | Add transactional retirement/rollback SQL with unsafe-state preflight and archive write rejection; document retained Prisma models. | AC5, AC6, AC7 | Fresh disposable loopback DB, retained-row snapshots, blocked-state tests, rollback. |
| T1.4 | T1.1-T1.3 | Update current docs and scripts, preserve old migration/spec files, write factual implementation evidence. | AC8 | Lint/build/schema/flow checks and independent diff review. |

## Implementation boundaries

- Keep all normal online domain functions, validation, ownership, MFA and gateway-confirmation rules.
- Keep an explicit HTTP 410 compatibility response for obsolete offline/LAN routes. This is not an operational subsystem.
- Remove feature-specific helpers and generated LAN client use, while retaining stored files/databases and historical SQL.
- Keep archive tables/enums/relationships; new SQL changes enforcement rather than deleting evidence.
- Disposable tests must verify a literal loopback address, create an owned random database, and drop only that owned database.
- No dependencies, production actions, commits or pushes are authorized here.

## Verification

Run lint, build, Prisma validation and generation, forward/rollback database proofs, focused auth/payment unit and browser tests, the ordinary server suites against a fresh disposable database, and PWA browser tests. Record failures and unavailable manual checks precisely; do not weaken tests to claim completion.

## Expert skills

- migration: reversible retirement and evidence preservation.
- cavecrew: focused dependency investigation and independent review.
- surgical-patch / verify-and-stop: preserve normal behavior and stop at the approved cleanup boundary.

## Risks

Active or unresolved local evidence blocks the retirement migration; never delete it to make the migration pass. A rollback requires maintenance, the matching prior application, and newly qualified local preparation before offline operation. Live rollout and device qualification remain outside this task.
