# Development roadmap: shared local-server outage fallback

- Feature: [spec.md](spec.md), revision 1
- Status: Plan 1 approved by the user on 2026-10-21 and implemented as a nonclinical prototype/design, ready for independent review. Plans 2-22 and the technical design still need approval/review.
- Created: 2026-10-21
- Initial roadmap creation was planning only. Current Phase 1 results and actual checks are in [impl-1-scope-and-design.md](impl-1-scope-and-design.md); no operational runtime, schema, migration, production data, commit, push or deployment change is implied.
- Skills used for this planning package: sdd-specify (carry forward existing approved answers), sdd-plan (phases/traceability), lean-build (bounded reusable slices), migration (preservation and compatibility).
- Independent review has not run. The traceability/decision self-check is a planning check, not evidence that outage operation works.

The normal system remains cloud-owned. One local server supplies the shared clinic queue during qualified outages; new patients remain drafts, and consultation payments are full cash only with paper references. Installing a PWA alone does not provide this capability.

## Phase sequence and exit gates

| Phase | Reviewable plans | Delivered result | Exit gate |
| --- | --- | --- | --- |
| 1. Design and baseline | 1 | Reviewed architecture, ownership/freshness proof, browser entry, security, rollback and future-scope alignment | Retirement baseline and shared-file ownership settled; no unresolved design blocker |
| 2. Local server and durable data | 2-4 | Separate cloud authority/local journal stores and restricted LAN service | Migrations preserve old evidence; trusted LAN shell starts without cloud integrations |
| 3. Daily preparation | 5-6 | Prepared personnel/devices, bounded access, selected records and complete checkpoints | Expiry, role isolation, minimal data and missing-delta refusal pass |
| 4. Automatic switching | 7-10 | Transactional cloud fences, writer coverage, automatic controller and prepared client | Partition/race proof shows at most one writer; unsupported takeover pauses safely |
| 5. Shared queue | 11-12 | Shared arrivals, call/serve/priority and multi-device updates | Two devices agree on committed queue; no duplicated number/arrival |
| 6. Diagnoses and registration drafts | 13-14 | Doctor diagnosis, diagnosis-gated completion and OPD draft capture | Doctor/secretary handoff works; drafts cannot enter clinical/billing flow |
| 7. Consultation billing and cash | 15-16 | Exact consultation bills and full cash capture with paper reference | Duplicate cash and active/uncertain gateway bills are blocked |
| 8. Synchronization | 17-20 | Durable receipt transport and safe registration/clinical/financial application | Retry/crash/order tests yield one canonical effect; conflicts retain original evidence |
| 9. Reconciliation and handover | 21 | Review worklist, cash totals, sealed journal and automatic cloud return | Cloud resumes only after a durable final sequence acknowledgment |
| 10. Qualification and pilot readiness | 22 | Fault matrix, backup/restore, hardware measures and operator runbook | Independent review and separately authorized supervised pilot readiness evidence |

Each phase depends on earlier exit gates. These are development milestones, not individually safe releases for clinic use.

## What must not be simplified

- A connection timeout does not establish exclusive ownership. The cloud transaction fence must cover admitted/in-flight requests, all APIs and scheduled writers.
- A lease timeout does not prove that the local snapshot includes the final cloud commit. A gap or unknown outcome must pause takeover.
- A local queue, diagnosis or cash save is successful only after its database transaction and journal commit.
- Receipt transport, canonical application and handover are three different durable states.
- A pre-existing online payment may complete while the clinic is disconnected. Its provider evidence remains recorded and can block cash application or handover.
- Daily access expiry blocks operational use but never deletes pending clinical/cash evidence. Late synchronization must run before conflicting day-rollover housekeeping.
- LAN/server/power loss can stop electronic operation. One designated machine does not provide automatic hardware failover.

## Proposed architecture to validate in Plan 1

Use the existing JavaScript/Express/React/Prisma/Postgres stack, with a restricted LAN runtime and database, selected projections and a durable operation journal. Preserve online Clerk and personnel MFA. Evaluate a trusted local application entry that routes normal operations to the cloud and activates local domain writes only during an owned outage. The alternative is a separately prepared local origin; the design must resolve startup and identity handoff explicitly.

Staff devices use the designated server's LAN name/address rather than their own localhost. PWA/service-worker features require a secure context; the localhost exception is not a replacement for trusted LAN HTTPS. Service workers are origin/path scoped, so the cloud shell cannot simply be assumed to cover a new LAN origin. See [MDN secure contexts](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts) and [MDN Service Worker API](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API), verified 2026-10-21. If cross-window preparation is selected, exact sender/target origin checks are required; see [MDN postMessage security](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage#security_concerns).

These are technical proposals, not completed code or additional business-scope approvals. Plan 1 must write and review design.md. If that design changes user-visible behavior, return only that decision to the user.

## Baseline and ownership order

1. Preserve the current uncommitted operational-offline removal and unrelated ClerkSecurityPages.jsx edit. Do not restore the deleted browser runtime.
2. Recheck the retirement baseline and reconcile the task index with the already-reviewed pricing/current schema. Production-launch work remains separate; establish explicit sequential ownership before changing shared auth/schema/payment files.
3. Complete/review Plan 1. Revalidate later paths and estimates against its selected design.
4. Implement one reviewable part at a time, review independently and commit only when the user asks. A source-control commit is not a deployment or a real-record pilot.

## Estimates and boundaries

There are 22 implementation plans, each estimated at about 280-380 lines of code/test diff (7,780 total estimated lines). These are sizing aids, not measured scope or calendar promises. Each plan names a mandatory split point if it grows beyond about 400 lines; migrations/generated output and review findings can require additional parts. No dates or hours are promised without the hardware/deployment design and a completed first slice.

No new dependency is assumed. The local database uses a separate Prisma configuration and migration directory; both cloud and local schemas require validation. The generic existing test runner is not a database-isolation guarantee.

Prior retirement checks passed lint/build/schema and focused browser/API checks. A staff billing assertion also failed on the untouched baseline. Reproduce/triage that known issue separately when measuring new regressions; do not claim a fully green server chain.

## Primary acceptance ownership

Each AC has one primary task. Test tasks verify it without claiming a second primary owner.

| Criterion | Primary plan/task | Required evidence |
| --- | --- | --- |
| AC01 | [Plan 1](plan-1-scope-and-design.md) / T1.1 | design trace review; source-of-truth consistency check; nonclinical protocol prototype |
| AC02 | [Plan 2](plan-2-cloud-authority-data.md) / T2.1 | disposable migration + uniqueness integration test |
| AC03 | [Plan 3](plan-3-local-journal-data.md) / T3.1 | local journal atomicity + migration isolation integration test |
| AC04 | [Plan 4](plan-4-local-runtime.md) / T4.1 | HTTP route allowlist and no-external-service smoke test |
| AC05 | [Plan 10](plan-10-client-entry-and-switching.md) / T10.1 | built LAN entry, switch, response-loss and cold-start Playwright tests |
| AC06 | [Plan 5](plan-5-daily-access.md) / T5.1 | capability/session HTTP tests and expiry boundary tests |
| AC07 | [Plan 5](plan-5-daily-access.md) / T5.1 | capability/session HTTP tests and expiry boundary tests |
| AC08 | [Plan 6](plan-6-snapshots-and-change-feed.md) / T6.1 | snapshot race, delta gap and minimized-projection integration tests |
| AC09 | [Plan 6](plan-6-snapshots-and-change-feed.md) / T6.1 | snapshot race, delta gap and minimized-projection integration tests |
| AC10 | [Plan 6](plan-6-snapshots-and-change-feed.md) / T6.1 | snapshot race, delta gap and minimized-projection integration tests |
| AC11 | [Plan 7](plan-7-authority-fence.md) / T7.1 | deterministic partition/interleaving and transactional fence integration tests |
| AC12 | [Plan 7](plan-7-authority-fence.md) / T7.1 | deterministic partition/interleaving and transactional fence integration tests |
| AC13 | [Plan 8](plan-8-cloud-writer-coverage.md) / T8.1 | writer coverage matrix plus gateway ingestion/maintenance integration tests |
| AC14 | [Plan 8](plan-8-cloud-writer-coverage.md) / T8.1 | writer coverage matrix plus gateway ingestion/maintenance integration tests |
| AC15 | [Plan 9](plan-9-automatic-state-machine.md) / T9.1 | fault-injected durable state-machine unit/integration tests |
| AC16 | [Plan 9](plan-9-automatic-state-machine.md) / T9.1 | fault-injected durable state-machine unit/integration tests |
| AC17 | [Plan 10](plan-10-client-entry-and-switching.md) / T10.1 | built LAN entry, switch, response-loss and cold-start Playwright tests |
| AC18 | [Plan 10](plan-10-client-entry-and-switching.md) / T10.1 | built LAN entry, switch, response-loss and cold-start Playwright tests |
| AC19 | [Plan 11](plan-11-shared-local-queue.md) / T11.1 | local queue concurrency and policy equivalence integration tests |
| AC20 | [Plan 11](plan-11-shared-local-queue.md) / T11.1 | local queue concurrency and policy equivalence integration tests |
| AC21 | [Plan 12](plan-12-shared-queue-interface.md) / T12.1 | two-context queue browser/realtime authorization tests |
| AC22 | [Plan 13](plan-13-local-diagnosis-and-completion.md) / T13.1 | multi-device diagnosis/completion and negative authorization tests |
| AC23 | [Plan 13](plan-13-local-diagnosis-and-completion.md) / T13.1 | multi-device diagnosis/completion and negative authorization tests |
| AC24 | [Plan 14](plan-14-registration-drafts.md) / T14.1 | draft persistence, scope isolation and downstream refusal tests |
| AC25 | [Plan 15](plan-15-consultation-bills.md) / T15.1 | local bill arithmetic, eligibility and revision integration tests |
| AC26 | [Plan 16](plan-16-cash-only-payments.md) / T16.1 | cash concurrency, gateway block and durable-response tests |
| AC27 | [Plan 16](plan-16-cash-only-payments.md) / T16.1 | cash concurrency, gateway block and durable-response tests |
| AC28 | [Plan 17](plan-17-durable-sync-transport.md) / T17.1 | transport authentication, hash deduplication, version and lost-ack integration tests |
| AC29 | [Plan 17](plan-17-durable-sync-transport.md) / T17.1 | transport authentication, hash deduplication, version and lost-ack integration tests |
| AC30 | [Plan 18](plan-18-registration-application.md) / T18.1 | registration retry, duplicate and no-implicit-visit integration tests |
| AC31 | [Plan 19](plan-19-clinical-application.md) / T19.1 | clinical mapping, dependency, authorization and day-rollover integration tests |
| AC32 | [Plan 20](plan-20-financial-application.md) / T20.1 | money invariants, duplicate settlement and late gateway evidence integration tests |
| AC33 | [Plan 20](plan-20-financial-application.md) / T20.1 | money invariants, duplicate settlement and late gateway evidence integration tests |
| AC34 | [Plan 21](plan-21-reconciliation-and-handover.md) / T21.1 | handover crash/partition and reconciliation authorization browser/integration tests |
| AC35 | [Plan 21](plan-21-reconciliation-and-handover.md) / T21.1 | handover crash/partition and reconciliation authorization browser/integration tests |
| AC36 | [Plan 22](plan-22-qualification-and-pilot.md) / T22.1 | end-to-end failure matrix, privacy inspection and signed hardware/manual readiness evidence |
| AC37 | [Plan 22](plan-22-qualification-and-pilot.md) / T22.1 | end-to-end failure matrix, privacy inspection and signed hardware/manual readiness evidence |
| AC38 | [Plan 22](plan-22-qualification-and-pilot.md) / T22.1 | end-to-end failure matrix, privacy inspection and signed hardware/manual readiness evidence |
| AC39 | [Plan 22](plan-22-qualification-and-pilot.md) / T22.1 | end-to-end failure matrix, privacy inspection and signed hardware/manual readiness evidence |
| AC40 | [Plan 22](plan-22-qualification-and-pilot.md) / T22.1 | end-to-end failure matrix, privacy inspection and signed hardware/manual readiness evidence |
| AC41 | [Plan 17](plan-17-durable-sync-transport.md) / T17.1 | transport authentication, hash deduplication, version and lost-ack integration tests |
| AC42 | [Plan 22](plan-22-qualification-and-pilot.md) / T22.1 | end-to-end failure matrix, privacy inspection and signed hardware/manual readiness evidence |

## Decision coverage

| Decision | Plans implementing or enforcing it |
| --- | --- |
| D1 | 1, 2, 4, 10, 22 |
| D2 | 1, 7, 9, 10 |
| D3 | 1, 2, 6, 7, 9, 10, 11, 21, 22 |
| D4 | 1, 2, 7, 8, 21 |
| D5 | 4, 5, 10, 11, 12, 13, 14, 19 |
| D6 | 14, 18 |
| D7 | 1, 2, 5, 6, 10, 14, 22 |
| D8 | 1, 5, 17, 22 |
| D9 | 1, 4, 5, 10, 17 |
| D10 | 1, 2, 3, 6, 7, 8, 9, 11, 12, 19 |
| D11 | 11, 12, 13, 15, 19 |
| D12 | 6, 13, 15, 16, 20 |
| D13 | 15, 16, 20, 21 |
| D14 | 6, 8, 15, 16, 20, 22 |
| D15 | 3, 9, 13, 14, 16, 17, 18, 19, 20, 21, 22 |
| D16 | 3, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22 |
| D17 | 1, 2, 7, 8, 9, 19, 20, 21 |
| D18 | 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 16, 17, 21, 22 |
| D19 | 1, 2, 3, 4, 10, 17, 22 |
| D20 | 1, 22 |
| D21 | 1, 22 |

## Plan index and estimates

| Plan | Phase | Estimated diff | Dependency |
| --- | --- | --- | --- |
| [1. Architecture and safety contract](plan-1-scope-and-design.md) | 1 | ~300 lines | retirement baseline |
| [2. Cloud authority and preparation metadata](plan-2-cloud-authority-data.md) | 2 | ~320 lines | 1 |
| [3. Local storage and synchronization evidence](plan-3-local-journal-data.md) | 2 | ~350 lines | 2 |
| [4. Restricted LAN application service](plan-4-local-runtime.md) | 2 | ~350 lines | 3 |
| [5. Daily staff and device preparation](plan-5-daily-access.md) | 3 | ~380 lines | 4 |
| [6. Prepared records and complete cloud checkpoints](plan-6-snapshots-and-change-feed.md) | 3 | ~380 lines | 5 |
| [7. Transactional ownership fencing](plan-7-authority-fence.md) | 4 | ~380 lines | 6 |
| [8. Fence every conflicting cloud writer](plan-8-cloud-writer-coverage.md) | 4 | ~380 lines | 7 |
| [9. Automatic outage and reconnect controller](plan-9-automatic-state-machine.md) | 4 | ~340 lines | 8 |
| [10. Prepared local client and clear connection states](plan-10-client-entry-and-switching.md) | 4 | ~370 lines | 9 |
| [11. Shared local queue transactions](plan-11-shared-local-queue.md) | 5 | ~380 lines | 10 |
| [12. Multi-device queue interface](plan-12-shared-queue-interface.md) | 5 | ~320 lines | 11 |
| [13. Doctor diagnosis and gated completion](plan-13-local-diagnosis-and-completion.md) | 6 | ~380 lines | 12 |
| [14. Draft-only new-patient registration](plan-14-registration-drafts.md) | 6 | ~280 lines | 13 |
| [15. Local consultation bill preparation](plan-15-consultation-bills.md) | 7 | ~370 lines | 14 |
| [16. Full cash collection with paper reference](plan-16-cash-only-payments.md) | 7 | ~350 lines | 15 |
| [17. Server synchronization and durable receipts](plan-17-durable-sync-transport.md) | 8 | ~380 lines | 16 |
| [18. Cloud registration and duplicate review](plan-18-registration-application.md) | 8 | ~280 lines | 17 |
| [19. Cloud application of local visits and diagnoses](plan-19-clinical-application.md) | 8 | ~380 lines | 18 |
| [20. Cloud bills, cash and provider reconciliation](plan-20-financial-application.md) | 8 | ~380 lines | 19 |
| [21. Reconciliation and automatic return to cloud](plan-21-reconciliation-and-handover.md) | 9 | ~380 lines | 20 |
| [22. Outage qualification, recovery and pilot readiness](plan-22-qualification-and-pilot.md) | 10 | ~350 lines | 21 |

## Paste-ready prompts

Run one block per implementation session after its plan is approved and dependencies pass review. The checked-in doctor script exists. No command below has been executed by this planning task. High-risk work requires independent review; do not compress all phases into one implementation/review session.

### Plan 1: Architecture and safety contract

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-1-scope-and-design.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-1-scope-and-design.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-1-scope-and-design.md
```

### Plan 2: Cloud authority and preparation metadata

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-2-cloud-authority-data.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-2-cloud-authority-data.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-2-cloud-authority-data.md
```

### Plan 3: Local storage and synchronization evidence

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-3-local-journal-data.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-3-local-journal-data.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-3-local-journal-data.md
```

### Plan 4: Restricted LAN application service

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-4-local-runtime.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-4-local-runtime.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-4-local-runtime.md
```

### Plan 5: Daily staff and device preparation

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-5-daily-access.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-5-daily-access.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-5-daily-access.md
```

### Plan 6: Prepared records and complete cloud checkpoints

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-6-snapshots-and-change-feed.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-6-snapshots-and-change-feed.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-6-snapshots-and-change-feed.md
```

### Plan 7: Transactional ownership fencing

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-7-authority-fence.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-7-authority-fence.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-7-authority-fence.md
```

### Plan 8: Fence every conflicting cloud writer

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-8-cloud-writer-coverage.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-8-cloud-writer-coverage.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-8-cloud-writer-coverage.md
```

### Plan 9: Automatic outage and reconnect controller

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-9-automatic-state-machine.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-9-automatic-state-machine.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-9-automatic-state-machine.md
```

### Plan 10: Prepared local client and clear connection states

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-10-client-entry-and-switching.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-10-client-entry-and-switching.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-10-client-entry-and-switching.md
```

### Plan 11: Shared local queue transactions

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-11-shared-local-queue.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-11-shared-local-queue.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-11-shared-local-queue.md
```

### Plan 12: Multi-device queue interface

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-12-shared-queue-interface.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-12-shared-queue-interface.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-12-shared-queue-interface.md
```

### Plan 13: Doctor diagnosis and gated completion

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-13-local-diagnosis-and-completion.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-13-local-diagnosis-and-completion.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-13-local-diagnosis-and-completion.md
```

### Plan 14: Draft-only new-patient registration

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-14-registration-drafts.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-14-registration-drafts.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-14-registration-drafts.md
```

### Plan 15: Local consultation bill preparation

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-15-consultation-bills.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-15-consultation-bills.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-15-consultation-bills.md
```

### Plan 16: Full cash collection with paper reference

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-16-cash-only-payments.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-16-cash-only-payments.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-16-cash-only-payments.md
```

### Plan 17: Server synchronization and durable receipts

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-17-durable-sync-transport.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-17-durable-sync-transport.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-17-durable-sync-transport.md
```

### Plan 18: Cloud registration and duplicate review

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-18-registration-application.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-18-registration-application.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-18-registration-application.md
```

### Plan 19: Cloud application of local visits and diagnoses

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-19-clinical-application.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-19-clinical-application.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-19-clinical-application.md
```

### Plan 20: Cloud bills, cash and provider reconciliation

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-20-financial-application.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-20-financial-application.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-20-financial-application.md
```

### Plan 21: Reconciliation and automatic return to cloud

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-21-reconciliation-and-handover.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-21-reconciliation-and-handover.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-21-reconciliation-and-handover.md
```

### Plan 22: Outage qualification, recovery and pilot readiness

Implement:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261021-local-clinic-outage/plan-22-qualification-and-pilot.md
```

Review in an independent session:

```text
/sdd-review .agents/features/20261021-local-clinic-outage/plan-22-qualification-and-pilot.md
```

Only after review passes and the user requests a commit:

```text
/sdd-ship .agents/features/20261021-local-clinic-outage/plan-22-qualification-and-pilot.md
```


## Release boundary

Finishing Plan 22 produces readiness evidence, not permission to deploy. Production migrations, network/origin/certificate changes, patient-record preparation and the supervised pilot require a concrete reviewed release task. Pending cash or diagnoses block destructive rollback and must remain recoverable.

