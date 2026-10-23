---
artifact: implementation
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: ready-for-review
risk: high-risk
---

Authorization: the user's explicit Phase 6 implementation request covers Plans 13–14. Plan/spec/review artifacts are unchanged; this is implementation evidence, not independent approval. Skills: sdd-implement, lean-build, migration. Source: approved spec revision 1, design.md and docs/proposed-project.md.

Review unit A: additive LAN diagnosis/completion schema, encrypted immutable diagnosis revisions, attributable actor/device/time, serving/assigned-doctor and entity-version guards. Review unit B: diagnosis-linked secretary completion, direct diagnosis journal dependency plus the preceding operation, stable command receipts and client integration. The existing online diagnosis field is extracted unchanged into DiagnosisInput and reused locally. No online clinical service, queue ordering algorithm or personnel permission changes.

Diagnosis and completion use the existing proof/authority/clock/epoch/global-lock/domain/journal/receipt transaction. Completed visits reject diagnosis edits. Secretary snapshots read committed content directly; OPD snapshots exclude diagnoses. Conflicting submissions retain typed text and original recorded revisions. Prepared cloud diagnoses retain signed checkpoint provenance and are not attributed to an invented local author. Completion is explicitly pending cloud application. Its immutable record supplies later billing eligibility; this phase creates no bill or payment.

Migration: server/prisma/lan/migrations/20261021220000_local_diagnosis_completion. Adds LocalDiagnosisRevision, LocalVisitCompletion and LocalClinicVisit.diagnosisVersion, composite scope/epoch/visit references, deferred journal references, bounds and immutable-evidence triggers. No cloud migration is needed: canonical diagnosis/status fields and roles already exist. Additive preservation was proved against pre-existing queue and journal rows in a disposable database. Cloud/LAN migrated schema comparisons both report no difference. No configured clinic database was migrated.

Checks performed:
- npm --prefix server run test:lan-clinical: 5 PASS, including migration preservation, multi-device completion, absent/stale diagnosis refusal, role/serving/expiry/oversize guards, journal failure rollback, recovery, immutable history, prepared-cloud provenance and rejection of mismatched prepared patient facts. An initial new negative test incorrectly expected different projections to coexist; the existing import correctly refused them. The corrected invariant test and full suite pass.
- Guarded queue/access/journal regression selection: 6 PASS. Server unit glob: 141 PASS. No external provider or real patient fixture.
- npm run test:e2e:lan: 1 PASS with four real browser contexts, actual synthetic cloud preparation, signed device requests, dropped committed diagnosis reply, one diagnosis revision and completion from another device. Screenshots inspected under output/lan-phase6.
- Device browser suite: 3 PASS on unchanged isolated rerun. One earlier run timed out at the first persistent-browser launch during concurrent validation; the other two cases passed. Ordinary PWA suite: 3 PASS.
- npm run build, both Prisma validation commands and git diff --check PASS. LAN client regenerated.
- Full npm run lint: FAIL, four no-undef errors in unrelated tests/browser/patient-payment-history.test.mjs:157,171. That file was untouched. The same full lint scope with only that file excluded passes.

Remaining: independent review (including earlier Plan 9 closure/Plans 10–12), Phase 7 billing/cash, later synchronization/handover and Phase 10 qualification. Normal configured-DB integration/Clerk E2E were not run; guarded synthetic local databases were used instead. Physical clinic TLS/Clerk installation, restricted-runtime-role proof, timed crash/restore drills and real clinic performance remain unqualified. All release defaults remain disabled. No commit, push, deployment or real clinic enablement.
