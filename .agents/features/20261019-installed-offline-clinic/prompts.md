# Phase-by-phase development: installed offline clinic

- Feature: [approved specification](spec.md), revision 1.
- Status: **planned, awaiting approval**. The scope is approved; these engineering plans are not automatically approved.
- Branch: `offlineModeImplementation`; **do not commit or push unless the user explicitly requests that separate action**.
- Work performed so far: specification, plans, a proposed ADR and task tracking only. No application or schema implementation; no migrations applied.
- Earlier `../20261016-offline-operation/` proposals are historical. Their old approval labels, cold-start restriction and deletion policies do not govern this feature.

## Phase order and outcomes

Follow numerical order for the first implementation. Independent review occurs at every required subpart boundary. Line estimates in each plan are approximate review budgets, not promises or calendar estimates. Where a phase contains two or three mandatory parts, implement and review one part at a time; split further before any part exceeds about 400 changed lines.

| Phase | Plan | Outcome | Prerequisites | Primary acceptance criteria |
| --- | --- | --- | --- | --- |
| 1 | [Scope and security design](plan-1-scope-and-security-contract.md) | Align the approved future scope, review the vault/recovery/API design and settle shared pricing ownership. | none | Architecture gate |
| 2 | [Device authority data](plan-2-device-grant-and-queue-claim-data.md) | Add device, grant, recovery-envelope and exclusive offline queue-claim persistence. | 1 | AC01, AC02, AC03 |
| 3 | [Durable capture data](plan-3-capture-and-replay-data.md) | Add replay receipts and staged clinical/cash evidence, with guarded rollback. | 2 | AC04, AC05, AC06 |
| 4 | [Online preparation and recovery](plan-4-online-preparation-and-recovery.md) | Issue bounded signed grants and provide same-user online vault recovery. | 2 | AC07, AC08, AC09, AC10 |
| 5 | [Prepared clinic data](plan-5-role-scoped-preparation-snapshots.md) | Download selected role-specific patients/visits/queue facts and doctor-owned rates. | 4; pricing baseline | AC11, AC12, AC13 |
| 6 | [Encrypted device storage](plan-6-encrypted-device-vault.md) | Commit encrypted drafts safely and preserve them through locking, expiry and restart. | 1, 4 | AC14, AC15, AC16, AC17 |
| 7 | [Offline reopening and unlock](plan-7-offline-reopen-and-unlock.md) | Reopen the installed app without Clerk/network initialization; add preparation and built-preview proof. | 5, 6 | AC18, AC19, AC20, AC21 |
| 8 | [Server capture and idempotency](plan-8-server-capture-and-idempotency.md) | Authenticate and durably receive each action without pretending it has been applied. | 3, 4 | AC22, AC23, AC24, AC25 |
| 9 | [Automatic synchronization](plan-9-automatic-sync-engine.md) | Sync while open/reachable, pause for sign-in and continue past waiting dependencies. | 6, 7, 8 | AC26, AC27, AC28, AC29, AC30 |
| 10 | [Staff registration drafts](plan-10-staff-registration-drafts.md) | Capture first-time-patient drafts and create official patient-only records on sync or review. | 7, 8, 9 | AC31, AC32, AC33 |
| 11 | [Secretary offline queue](plan-11-secretary-offline-queue.md) | Admit prepared existing patients, call/serve/finish turns and retain temporary versus official numbers. | 5, 7, 8, 9 | AC34, AC35, AC36, AC37 |
| 12 | [Doctor diagnosis drafts](plan-12-doctor-diagnosis-drafts.md) | Capture prepared-visit notes and provide identified post-sync documentation for new secretary visits. | 7, 8, 9 | AC38, AC39, AC40 |
| 13 | [Clinical history application](plan-13-clinical-history-finalization.md) | Join diagnosis/history safely; preserve queue identity, live pointers and notification rules. | 8, 11, 12 | AC41, AC42, AC43, AC44 |
| 14 | [New bills and cash capture](plan-14-new-offline-bills-and-cash-capture.md) | Create new offline consultation bills and immutable cash/paper-receipt evidence. | 5, 9, 11 | AC45, AC46, AC47, AC48 |
| 15 | [Cash application and integrity](plan-15-cash-application-and-integrity.md) | Post one compatible canonical cash payment after clinical and financial checks. | 8, 13, 14 | AC49, AC50, AC51, AC52, AC53 |
| 16 | [Review and return to live](plan-16-reconciliation-and-recovery-ui.md) | Resolve owning-role conflicts, recover access and explicitly resume unfinished clinic work. | 10, 12, 13, 15 | AC54, AC55, AC56, AC57, AC58 |
| 17 | [Qualification and release evidence](plan-17-offline-qualification-and-release.md) | Run installed/built-worker, fault, regression, physical-device and rollback gates. | 1-16 | AC59, AC60, AC61, AC62, AC63, AC64 |

## Milestones and concrete limits

- Phases 1-5 establish policy, persistence and prepared authority/data. They do not enable clinic capture.
- Phases 6-9 prove safe storage, cold reopening and synchronization. Test builds may use synthetic fixtures; release capture remains disabled.
- Phases 10-13 make registration, local queue turns and doctor documentation converge. First-time staff drafts remain outside the secretary electronic queue until official registration syncs.
- Phases 14-16 support new cash bills and reconciliation. Saving money evidence is separate from officially crediting a bill; a missing diagnosis does not erase cash evidence.
- Phase 17 qualifies the complete system before any separately authorized pilot/rollout. A built service worker and physical installed-device walkthrough are required.
- Independent devices do not share new arrivals or diagnoses during an outage. Doctor notes for secretary-created offline visits require manual consultation notes and identified post-sync entry.
- A queue claim prevents a second offline writer; it does not freeze every online actor or guarantee globally current queue order during a partial outage.
- Expiry stops new capture. It does not delete unsynced work or prevent later authorized submission of previously valid captures.
- Browser persistence/encryption are not a device-loss backup or protection against a compromised unlocked device. No background synchronization while closed is guaranteed.

## Before implementation

1. Obtain approval of these plans; leave their status `planned` until that happens.
2. Complete Phase 1 first, including independently reviewed `design.md`, the future-scope/source-of-truth amendment and precise reviewed pricing/shared-file ownership baseline. A commit or push of the pricing work is not implied.
3. Review and record the exact baseline for each part. If earlier reviewed uncommitted work is present, preserve it and agree file ownership; do not reset, stash or overwrite it. Committing requires a separate user request.
4. Apply additive migrations only in an explicitly verified disposable localhost database for development/tests. The existing integration runner does not isolate the normal database for you.
5. Run the feature-scoped document preflight below. `-AllowProjectTemplate` only accommodates pre-existing explanatory comment placeholders in project.md; it does not waive spec, traceability, security or review gates. Report unrelated skill-mirror/kit drift instead of changing it silently.

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path . -Feature 20261019-installed-offline-clinic -AllowProjectTemplate
```

## Per-phase prompts

Each implementation prompt is for use **after plan approval**. It creates no authorization for production data, new dependencies, public tunnels, commits or pushes. Run each review in an independent context. Do not use an all-in-one shortcut for this high-risk feature.

### Phase 1: Scope and security design

Review budget: approximately 250-400 documentation lines per reviewed part, not a time estimate. Split after ownership/scope alignment, before security contracts, if the design exceeds the review budget.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-1-scope-and-security-contract.md
Follow spec revision 1; this documentation phase produces the design for review before later code work. Complete only its first reviewable part. Preserve unrelated work. Do not change application code/schema, commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-1-scope-and-security-contract.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

### Phase 2: Device authority data

Review budget: about 680 lines of diff, in two independently reviewed parts: 2A additive data/rollback (~330), then 2B serialized claim persistence/tests (~350). Stop and split again before any part exceeds about 400 lines.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-2-device-grant-and-queue-claim-data.md
Follow spec revision 1 and the reviewed design. Implement only the first unreviewed part named by this plan; stop at its review boundary. Preserve unrelated work. Do not commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-2-device-grant-and-queue-claim-data.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

### Phase 3: Durable capture data

Review budget: about 550-700 implementation diff lines in two required reviewed parts: 3A receipt/state persistence and tests, about 250-300; 3B domain staging migration and preservation tests, about 300-400. Split either part again before exceeding 400.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-3-capture-and-replay-data.md
Follow spec revision 1 and the reviewed design. Implement only the first unreviewed part named by this plan; stop at its review boundary. Preserve unrelated work. Do not commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-3-capture-and-replay-data.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

### Phase 4: Online preparation and recovery

Review budget: about 740 lines of diff in separately reviewed 4A issuance/validation (~380) and 4B recovery/authorization tests (~360). Split before extending either part beyond about 400 lines.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-4-online-preparation-and-recovery.md
Follow spec revision 1 and the reviewed design. Implement only the first unreviewed part named by this plan; stop at its review boundary. Preserve unrelated work. Do not commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-4-online-preparation-and-recovery.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

### Phase 5: Prepared clinic data

Review budget: about 650 lines of diff, split at reviewed 5A role projections (~330) and 5B rate/manifest consistency (~320). Add another reviewable part if boundary/race tests push a part beyond about 400 lines.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-5-role-scoped-preparation-snapshots.md
Follow spec revision 1 and the reviewed design. Implement only the first unreviewed part named by this plan; stop at its review boundary. Preserve unrelated work. Do not commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-5-role-scoped-preparation-snapshots.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

### Phase 6: Encrypted device storage

Review budget: about 760 lines of diff, with independent review after 6A crypto/wrapping (~370) and 6B transactional storage/isolation (~390). Split before a part exceeds about 400 lines; do not omit failure tests to meet an estimate.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-6-encrypted-device-vault.md
Follow spec revision 1 and the reviewed design. Implement only the first unreviewed part named by this plan; stop at its review boundary. Preserve unrelated work. Do not commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-6-encrypted-device-vault.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

### Phase 7: Offline reopening and unlock

Review budget: about 780 lines of diff in two separately reviewed parts: 7A Clerk-independent bootstrap/unlock/built-preview fixture (~390), then 7B preparation/clock/update preservation (~390). Split again if either part grows; no development-server-only substitute for offline proof.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-7-offline-reopen-and-unlock.md
Follow spec revision 1 and the reviewed design. Implement only the first unreviewed part named by this plan; stop at its review boundary. Preserve unrelated work. Do not commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-7-offline-reopen-and-unlock.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

### Phase 8: Server capture and idempotency

Review budget: about 500-650 implementation diff lines in two required reviewed parts: 8A ingestion/auth/status and negative tests, about 300-350; 8B atomic application seam and transaction-fault tests, about 200-300. Split either part again before exceeding 400.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-8-server-capture-and-idempotency.md
Follow spec revision 1 and the reviewed design. Implement only the first unreviewed part named by this plan; stop at its review boundary. Preserve unrelated work. Do not commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-8-server-capture-and-idempotency.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

### Phase 9: Automatic synchronization

Review budget: approximately 300-400 changed lines per reviewed part. Split after the pure dependency scheduler and lease tests, before browser/status integration, if the phase would exceed that budget.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-9-automatic-sync-engine.md
Follow spec revision 1 and the reviewed design. Implement only the first unreviewed part named by this plan; stop at its review boundary. Preserve unrelated work. Do not commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-9-automatic-sync-engine.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

### Phase 10: Staff registration drafts

Review budget: about 500-650 implementation diff lines in two required reviewed parts: 10A local staff form/save, about 200-300; 10B patient-only application and concurrency proof, about 300-350. Stop and split either part again if it exceeds 400.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-10-staff-registration-drafts.md
Follow spec revision 1 and the reviewed design. Implement only the first unreviewed part named by this plan; stop at its review boundary. Preserve unrelated work. Do not commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-10-staff-registration-drafts.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

### Phase 11: Secretary offline queue

Review budget: about 600-700 changed lines including tests, in two independently reviewed parts of about 300-350 lines. Mandatory split after Phase 2; split earlier if either part exceeds 400 lines. Keep each new source file below 300 lines where practical and never above 500.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-11-secretary-offline-queue.md
Follow spec revision 1 and the reviewed design. Implement only the first unreviewed part named by this plan; stop at its review boundary. Preserve unrelated work. Do not commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-11-secretary-offline-queue.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

### Phase 12: Doctor diagnosis drafts

Review budget: about 550-700 implementation diff lines in two required reviewed parts: 12A prepared-appointment local drafts, about 250-350; 12B exact server matching/post-sync note entry, about 300-350. Split either part again if it exceeds 400.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-12-doctor-diagnosis-drafts.md
Follow spec revision 1 and the reviewed design. Implement only the first unreviewed part named by this plan; stop at its review boundary. Preserve unrelated work. Do not commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-12-doctor-diagnosis-drafts.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

### Phase 13: Clinical history application

Review budget: about 550-700 implementation diff lines in two required reviewed parts: 13A identity/history/diagnosis finalization, about 300-400; 13B active-return guards and fault tests, about 250-300. Split either part again before exceeding 400.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-13-clinical-history-finalization.md
Follow spec revision 1 and the reviewed design. Implement only the first unreviewed part named by this plan; stop at its review boundary. Preserve unrelated work. Do not commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-13-clinical-history-finalization.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

### Phase 14: New bills and cash capture

Review budget: about 650-750 changed lines including tests, split into Part A (calculator/capture contracts, about 300-350) and Part B (capture UI/provisional evidence, about 350-400). Mandatory independent review at the Phase 2 boundary; split further if a part exceeds 400 lines.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-14-new-offline-bills-and-cash-capture.md
Follow spec revision 1 and the reviewed design. Implement only the first unreviewed part named by this plan; stop at its review boundary. Preserve unrelated work. Do not commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-14-new-offline-bills-and-cash-capture.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

### Phase 15: Cash application and integrity

Review budget: about 600-750 implementation diff lines in two required reviewed parts: 15A bill/cash staging and conflict checks, about 300-350; 15B atomic application/provenance and concurrency/fault tests, about 300-400. Split either part again if larger than 400.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-15-cash-application-and-integrity.md
Follow spec revision 1 and the reviewed design. Implement only the first unreviewed part named by this plan; stop at its review boundary. Preserve unrelated work. Do not commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-15-cash-application-and-integrity.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

### Phase 16: Review and return to live

Review budget: about 850-1,000 changed lines including tests, in three independently reviewed parts of about 280-350 lines: review transport/presentation, authorized decisions/recovery integration, then live-resume integration. Mandatory split at each phase boundary; split further rather than exceeding 400 lines per part.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-16-reconciliation-and-recovery-ui.md
Follow spec revision 1 and the reviewed design. Implement only the first unreviewed part named by this plan; stop at its review boundary. Preserve unrelated work. Do not commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-16-reconciliation-and-recovery-ui.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

### Phase 17: Qualification and release evidence

Review budget: about 850-1,100 changed lines of focused fixtures/tests/guidance, in three independently reviewed parts of about 280-380 lines: integrated browser faults, workflow/online regression proof, then documentation and release/rollback evidence. Split at every phase boundary and again if any part exceeds 400 lines.

After approval, implement only the first unreviewed required part:

```text
/sdd-implement .agents/features/20261019-installed-offline-clinic/plan-17-offline-qualification-and-release.md
Follow spec revision 1 and the reviewed design. Implement only the first unreviewed part named by this plan; stop at its review boundary. Preserve unrelated work. Do not commit, push, deploy, start a public tunnel, or access a non-local database.
```

Then request independent review of that exact part/baseline:

```text
/sdd-review .agents/features/20261019-installed-offline-clinic/plan-17-offline-qualification-and-release.md
Review only the completed part against spec revision 1, the plan and the real baseline diff. Record actual checks, remaining parts, unverified device/provider paths and any migration-preservation evidence. Do not commit or push.
```

After a passing review, continue the next named part or eligible phase. Use `/sdd-ship` only if the user separately asks for a commit; do not infer push authorization.

## Acceptance ownership

The following is the primary owner mapping. Later integration/release tests may exercise these again; that does not transfer or duplicate primary ownership.

| Acceptance criterion | Plan | Task | Planned proof |
| --- | --- | --- | --- |
| AC01 | 2 | T2.1 | New `server/tests/integration/offline-authority-migration.test.js`: distinct identities, exact provenance, FK restrictions |
| AC02 | 2 | T2.2 | New `server/tests/integration/offline-queue-claim-flow.test.js`: two concurrent devices, retry, expiry/release history, no live-operation freeze |
| AC03 | 2 | T2.3 | Migration suite: before/after invariants; rollback empty tables succeeds, dependent/unresolved/recoverable data refuses |
| AC04 | 3 | T3.1 | State distinction, same identity/same outcome, changed payload rejection and two-request race |
| AC05 | 3 | T3.1 | State distinction, same identity/same outcome, changed payload rejection and two-request race |
| AC06 | 3 | T3.2 | Unresolved retention, >7-day delayed cash, identity tombstones, upgrade and destructive rollback refusal |
| AC07 | 4 | T4.1 | New `server/tests/integration/offline-preparation-flow.test.js`: allowed personnel scope and denied role/permission/MFA/assignment/device inputs |
| AC08 | 4 | T4.2 | New `server/tests/unit/offline-grant-crypto.test.js`: hospital-date/clinic-end/12h boundaries, missing window and ended window |
| AC09 | 4 | T4.3 | Grant unit cross-runtime fixtures: altered payload/signature, unknown format/key/algorithm, foreign device/user/scope |
| AC10 | 4 | T4.4 | New `server/tests/integration/offline-recovery-flow.test.js`: fresh exact-user recovery after expiry, audit, cross-user denial, no mutation/deletion on failure |
| AC11 | 5 | T5.1 | New `server/tests/integration/offline-snapshot-flow.test.js`: role field allowlists, selected identity checks, foreign doctor/patient and directory/history leakage negatives |
| AC12 | 5 | T5.2 | Snapshot suite: two doctors with different rates; exact decimals/revisions; historical bill unchanged |
| AC13 | 5 | T5.3 | Snapshot suite plus Plan 7 browser coverage: missing section/page, oversized set, version/assignment race, digest mismatch and partial save all withhold Ready |
| AC14 | 6 | T6.1 | New `tests/unit/offline-vault-crypto.test.js`: round trip, IV uniqueness, AAD tamper/cross-user swap, no raw phrase/token/plaintext cache |
| AC15 | 6 | T6.2 | New `tests/e2e/offline-vault.spec.js`: request-success then transaction-abort, quota/write interruption; no false saved state |
| AC16 | 6 | T6.3 | Vault browser suite: expiry, logout failure, switch account, reopen and original-user recovery preserve unreadable pending records |
| AC17 | 6 | T6.4 | Vault browser suite: missing crypto/IDB, denied persistence, quota/round-trip failure all block readiness with a reason |
| AC18 | 7 | T7.1 | New `tests/e2e/offline-unlock.spec.js`: prepare fixture, close/relaunch with the same persisted synthetic profile, block all requests, reopen deep link with Clerk unavailable |
| AC19 | 7 | T7.2 | Unlock suite: correct/incorrect phrase, foreign user/device, unsupported grant and denied role/action; no clinic plaintext before success |
| AC20 | 7 | T7.3 | New `tests/unit/offline-clock.test.js` and unlock suite: clinic boundary/12h, rollback, suspend/resume and capture-after-expiry preserve pending work |
| AC21 | 7 | T7.4 | Unlock/vault suites: old/new reader, interrupted upgrade/update, pending registration/diagnosis/cash fixtures retained; no empty replacement |
| AC22 | 8 | T8.1 | Role/MFA/device/grant/scope/bound/format negatives and valid expired-at-delivery capture |
| AC23 | 8 | T8.2 | Receipt success while dependency waits never reports canonical Synced |
| AC24 | 8 | T8.3 | Assignment/account/record change preserves evidence without unauthorized mutation/disclosure |
| AC25 | 8 | T8.4 | Effect+APPLIED+audit commit together; injected failure commits none; response-loss retry |
| AC28 | 9 | T9.1 | NEW `tests/unit/offline-sync-scheduler.test.js`: completion waiting, later diagnosis/unrelated work continues |
| AC26 | 9 | T9.2 | NEW built-preview `tests/e2e/offline-sync.spec.js`: browser online/API down, then reachable automatically drains |
| AC27 | 9 | T9.3 | Same-user 401/MFA pause and reauthentication test; no cross-account replay |
| AC29 | 9 | T9.4 | Two tabs, stale lease, commit then response loss, process restart; one effect and retained payload |
| AC30 | 9 | T9.5 | Receipt versus application/waiting/review UI assertions; reopen-online resumes |
| AC31 | 10 | T10.1 | Offline draft survives restart, quota failure reports unsaved, no official number/queue/visit |
| AC32 | 10 | T10.2 | Patient-only creation or minimized duplicate-review result, no visit/link/invitation |
| AC33 | 10 | T10.3 | Same-key, same-person different-key race, lost-response retry and repeated review decision |
| AC34 | 11 | T11.1 | Reject new-patient bodies, unsynced staff drafts and patient IDs outside prepared scope; accept a prepared existing patient. |
| AC35 | 11 | T11.2 | Persist call/serve/finish/skip order and times; finish releases next turn without diagnosis; failed commits never advance it. |
| AC36 | 11 | T11.3 | Existing number survives restart; new arrivals get unique temporary labels and visible preparation time. |
| AC37 | 11 | T11.4 | Other tab/device cannot edit; expired grant stops capture; approved priority/lane fixtures match the existing rule. |
| AC38 | 12 | T12.1 | Only prepared own appointments; author/text retained through restart, expiry and storage failure |
| AC39 | 12 | T12.2 | Secretary-only visit visible only after sync to its doctor; manual note precedes completion |
| AC40 | 12 | T12.3 | Diagnosis-first/history-first converge; changed diagnosis and wrong/ambiguous identity preserved for review |
| AC41 | 13 | T13.1 | Existing appointment/number preserved, new visit once, duplicate/competing live state reviewed |
| AC42 | 13 | T13.2 | Both arrival orders, missing diagnosis waits, changed note review, effect+acks+audit atomic |
| AC43 | 13 | T13.3 | No delayed queue/SMS events, different serving pointer unchanged, same-row pointer conflict reviewed |
| AC44 | 13 | T13.4 | Active local history retained, no blind call/serve replay, fresh version-bound explicit-resume proposal |
| AC45 | 14 | T14.1 | New local bill with no canonical bill; exact rate/line/discount parity; stale or other-doctor prerequisites refused. |
| AC46 | 14 | T14.2 | Locally finished visit + positive CASH/full payment/paper reference required; partial, zero-total and other methods refused. |
| AC47 | 14 | T14.3 | Amount/time/reference survives restart and grant expiry; receipt loss/retries do not alter totals; no discard control. |
| AC48 | 14 | T14.4 | Pending clinical/financial/received-only states never show official paid receipt or gateway-confirmed badge. |
| AC49 | 15 | T15.1 | Capture received before diagnosis/history/bill application, no lost cash and no paid status |
| AC50 | 15 | T15.2 | Completed valid visit only; unsettled compatible bill; provider-call spy remains zero |
| AC51 | 15 | T15.3 | Rate/bill/payment changes preserve both states, no adjustment/overwrite/refund |
| AC52 | 15 | T15.4 | Same-key/different-key duplicate, concurrent online payment, response loss and atomic audit/ack fault proof |
| AC53 | 15 | T15.5 | Delayed replay timestamps remain distinct, original collected values retained |
| AC54 | 16 | T16.1 | Exact original/current/reason/role projection; cross-account/doctor probes refused; RECEIVED never rendered Synced. |
| AC55 | 16 | T16.2 | Explicit existing/different-person choices; repeated decision creates at most one patient and no queue/history merge. |
| AC56 | 16 | T16.3 | Forgotten phrase recovered online with required assurance; wrong account and interrupted recovery retain sealed work. |
| AC57 | 16 | T16.4 | Role/permission/version checks; audit atomicity; payload retained until terminal acknowledgement; no generic refund. |
| AC58 | 16 | T16.5 | Fresh canonical mapping, owner confirmation, CAS conflict, official numbers, protected serving pointer and no stale replay. |
| AC59 | 17 | T17.1 | Generated SW controls app; cold restart/navigation/API exclusion tests; development results explicitly separate. |
| AC60 | 17 | T17.2 | Named supported device/build with actual install/offline relaunch/unlock/reconnect/recovery evidence. |
| AC61 | 17 | T17.3 | Documented storage/auth/time/version/concurrency/dependency/payment failures retain exact pending work. |
| AC62 | 17 | T17.4 | Existing online auth/MFA/role/order/price/booking/gateway behavior checked; provider-unavailable paths disclosed. |
| AC63 | 17 | T17.5 | Capture stays disabled until gates pass; implementation docs distinguish delivered/planned/qualification-pending. |
| AC64 | 17 | T17.6 | Recovery/drain survive disable; unresolved data/readers/dedupe retained; destructive rollback refused. |

## Validation and migration expectations

- Planning verification checks document structure, relative links, all 64 primary AC/task owners, decision coverage, phase order and whitespace. It is not implementation QA.
- Existing checks to run when the owning code exists: `npm run lint`, `npm run build`, `npm run db:validate`; use the specific safe-fixture commands in each plan before the full suite.
- New offline tests, scripts and `playwright.offline.config.js` listed in plans do not exist on the planning baseline. Add them in their owning phase; never report proposed commands as already passing.
- The normal browser config runs Vite development. Phase 7 creates the built-preview harness; Phase 17 extends it for end-to-end qualification.
- Phases 2-3 require additive Prisma migrations, rollback guards and data-preservation rehearsals for devices/grants/recovery/claims and durable staged/replay records. Plan 15 may require only a narrowly reviewed additive canonical provenance relation if the staging links are insufficient.
- No migration is applied by this planning task. Database validation/rehearsal results must be recorded when those schema changes are actually implemented.
- Expert guidance used: `sdd-specify`, `sdd-plan`, `lean-build`, `migration`, and `verify-and-stop`. Implementing module-documentation updates additionally uses `document-module`.
