---
artifact: review
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: pass
risk: high-risk
---

# Review 1: architecture and switching proof

- Plan: `plan-1-scope-and-design.md`; spec revision 1.
- Reviewer: independent reviewer agent `/root/phase1_review`, 2026-10-21.
- Independent from implementation: yes. This reviewer did not implement or modify the prototype, tests, application, design, spec, plan or implementation report.
- Baseline: `fb4b226ca71ab243c6798d423400d2f6b30bef04`, with pre-existing uncommitted operational-offline retirement and the separate Clerk security UI edit. There is no clean commit isolating Phase 1 from that earlier work.
- Diff scope: the new `server/tests/prototypes/lanAuthorityModel.js`, `server/tests/unit/lan-ownership-design.test.js`, `server/tests/prototypes/lan-entry-trust.ps1`, Phase 1 script additions in root/server package files, feature design/report/approval metadata and the future-scope paragraphs in `docs/proposed-project.md`. The previously reported retirement changes are baseline, not new Phase 1 application changes.
- Expert skills: `sdd-review`, `cavecrew` reviewer output contract, `lean-build` (bounded nonclinical scope), `migration` (future readers/writers, compatibility, preservation and safe rollback).

## Round 1 (2026-10-21)

- Scope reviewed: all Phase 1 deliverables, including the explicitly limited TLS experiment.
- Verdict: **pass for AC01 and Phase 1 design only**. No blocker or major findings. This permits dependent development; it does not establish an operational outage service or a clinic release.

### Checks run by this reviewer

| Command | Actual result |
| --- | --- |
| `npm --prefix server run test:lan-design` | PASS, 11/11; includes 20,000 deterministic delivery/restart steps and explicit partition, stale-acknowledgment, checkpoint, deduplication, expiry and handover cases. |
| `npm --prefix server run test:lan-entry-design` | PASS with the existing normal built client: two simulated HTTPS clients; two entry assets each; unknown certificate and wrong hostname rejected; zero external requests, physical devices or certificate files. |
| `npm run lint` | PASS. |
| `npm run db:validate` | PASS, Prisma schema validation only; no database query or migration. |
| `git diff --check` | PASS. |
| `git diff --exit-code -- server/prisma/schema.prisma server/prisma/migrations` | PASS at review time; Phase 1 changes neither schema nor old migrations. |
| Production-import search for `lanAuthorityModel` / `lan-entry-trust` in `server/src`, `client/src`, `server/scripts`, `scripts` | No production imports. |
| File-size check | Model 167 lines; model tests 166 lines; TLS experiment 63 lines, each below the 500-line hard limit. |

No new build was needed to execute this nonclinical review: the existing built application's entry assets were read by the TLS experiment. DB-dependent full `npm run test`, full cloud E2E and PWA E2E were not rerun by this reviewer. They are not counted as independently passing checks here. Plan 1 explicitly excludes integration/migration work merely to validate its design. The implementer's earlier build/PWA results remain reported evidence rather than this reviewer's results.

### Acceptance

| Criterion / required dimension | Met? | Evidence |
| --- | --- | --- |
| AC01: independently reviewed design before dependent implementation | Yes, for this architecture slice | This review against the actual new code, spec, accepted decisions and design. |
| Ownership, transaction drain and lost responses | Yes, as a modeled contract | `design.md:34`, `:36`, `:52`, `:54`, `:56`; tests `quiet outage takeover fences cloud admission and a second local writer`, `lost invalidation acknowledgment pauses local before cloud can commit`, `an admitted transaction must drain; a timeout cannot arm stale data`, and `aborted permits cannot revive after standby rearming and takeover`. |
| Checkpoint consistency and initial snapshot | Yes, as a design requirement | `design.md:62`, `:64`; tests reject discontinuous previous/new sequence values and assert READY matches the modeled cloud checkpoint. Payload completeness is an explicit later adapter obligation. |
| Bounded clocks, clinic-day boundary and recovery | Yes, as a design requirement | `design.md:110`; clock/expiry test locks capture while allowing retained-evidence sealing. The prototype tests refusal semantics; actual clock anchoring, suspend/restart provenance and clinic-day computation remain later implementation. |
| Authentication, keys, scoped capabilities and trust topology | Yes, as a design requirement | `design.md:20`, `:22`, `:26`, `:96`, `:104`-`:111`; purpose-confusion and identity-mismatch tests; strict-TLS hostname/certificate experiment. The model expressly assumes authentic messages and does not implement signatures or Clerk. |
| Compatibility and legacy preservation | Yes, design and no Phase 1 mutation | `design.md:115`, `:117`, `:119`, `:129`; unchanged schema/migrations; old messages remain assigned to retirement routes rather than LAN protocols. |
| Safe rollback and unresolved work | Yes, as a design requirement | `design.md:127`-`:129`; reconciliation test refuses handover with gaps or REVIEW items, retains operations and replays the prior handover result. |
| Source-of-truth exception | Yes | `docs/proposed-project.md:94`-`:96` clearly distinguish approved future LAN scope from currently retired online-only behavior. |
| Concrete non-functional targets, receipt series and custody | Yes, defined rather than measured | `design.md:109`, `:121`, `:133`-`:146`; explicit hardware qualification and retention gates remain. |

### Traceability

| Task | Test / evidence | Result |
| --- | --- | --- |
| T1.1 | Design topology/sequence/state/contracts/security/compatibility/rollback/targets; isolated authority model; future-scope alignment | Met for Phase 1 design. No clinical or production path imports the prototype. |
| T1.2 | Independently passing model and strict-TLS experiment; candid implementation report; this review | Met for nonclinical verification. The physical-device portion is retained as unverified downstream evidence, not counted as delivered Phase 1 runtime. |

### Findings

No blocker, major or minor code findings in this bounded Phase 1 scope.

The message-purpose guard correctly prevents passing a cloud WRITE_INTENT directly as a local BLOCKED_ACK. Stale acknowledgments cannot revive a terminal reservation; missing terminal checkpoints keep standby blocked. Handover leaves the old local writer sealed and requires receipt acceptance before the new local standby can acknowledge a cloud mutation. The documented availability cost is material and explicit: preparing an appliance adds a durable acknowledgment dependency to affected normal cloud writes. No timeout or force-cloud shortcut is proposed.

### Scope and preservation

- The operational-offline retirement, unrelated Clerk UI edit and other feature changes were inspected only to establish scope, not re-reviewed as Phase 1 work.
- No dependency, schema, migration, application endpoint, role/permission or runtime authorization change belongs to Phase 1. No migration is needed because all new executable state lives in a synthetic in-memory model.
- Other feature files and legacy evidence were not modified by this reviewer. No commit, push, deployment, production access or OS trust installation occurred.
- Review updates only this artifact. The parent implementer owns the feature task row while accepting the later explicit Phase 2 instruction, so this reviewer reports the passed gate to that owner rather than racing its status update.

### Evidence still required in later plans

- A two-simulated-client Node experiment is not two clinic devices, a browser cold start or Clerk-origin qualification. Plan 4/AC05 and Phase 10 must establish actual HTTPS/DNS/CA/asset/bootstrap behavior on the chosen deployment and devices.
- Model serialization and JSON restoration are not PostgreSQL transaction isolation, fsync or crash durability. Later database/fence/journal plans must prove those boundaries, including independently running processes and stale epochs.
- The model assumes authentic messages and complete checkpoint payloads. Signed purpose-bound envelopes, key rotation, exact issuer/audience/device binding, authorization, manifest completeness and supported-version handling require implementation and negative boundary tests.
- Gateway evidence, cash reconciliation, storage encryption, custody, restore timing, real workload measures and a separately authorized supervised clinic pilot remain unverified. No operational release follows from this pass.
- Before changing shared application files, the Phase 2 implementer must confirm sequential ownership against the pricing/launch work and preserve the captured retirement/auth UI baseline. The review does not authorize overwriting that work.

Next: the parent may execute the user-authorized Phase 2 plans against this reviewed contract. Shipping remains a separate user-requested action.
