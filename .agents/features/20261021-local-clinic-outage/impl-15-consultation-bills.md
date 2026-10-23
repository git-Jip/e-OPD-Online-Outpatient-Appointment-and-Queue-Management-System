---
artifact: implementation
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: ready-for-review
risk: high-risk
---

Authorization: the user's Phase 7 implementation request covers Plans 15–16 of approved spec revision 1. Skills: sdd-implement, lean-build, migration. Spec, plans and independent review verdicts remain unchanged. This is implementation evidence, not release approval.

Review unit A: shared/lanMoney.js and billing/contracts.js use bounded string inputs and exact BigInt cents; normal payment-service labels/limits are reused. Review unit B: billing/context.js and bills.js retain encrypted immutable original and edited bill snapshots, doctor rate identity/revision, services, discount, total, checkpoint and canonical bill identity/revision. Saved historical prices are preserved; newly selected rates require their prepared revision. Review unit C: LocalBilling plus extracted AdditionalServiceRows reuse the existing dialog/fields/row layout. Against the saved pre-edit PaymentWorkspacePage baseline, the ordinary online change is only the row extraction/import; unrelated working edits remain intact. Review unit D: focused billing/cash tests and the extended real-server browser flow, separately reviewable from persistence/services/UI.

Only completed, selected consultations under the signed assigned doctor can be billed. Locally completed visits retain their completion operation as a journal dependency. Registration draft IDs cannot be billed. Posting/editing requires financially consistent prepared facts, a prepared own-doctor rate, no active/uncertain/unresolved gateway state, and the current bill/global revisions. Missing/retired rate ownership is conservatively held for online review. Posted bills cannot become drafts; captured cash freezes the bill. Local labels never imply verified cloud payment.

Migrations: server/prisma/lan/migrations/20261022000000_local_consultation_billing_cash adds bill/revision/cash models, exact amount relationships, deferred journal FKs, one-settlement/paper-reference uniqueness and immutable evidence/freeze guards. The forward-only 20261022000500_local_bill_source_guard closes PostgreSQL CHECK null semantics for the canonical ID/revision pair, without editing the earlier exercised migration. Only disposable loopback eopd_lan_test_* databases were migrated. Existing queue/evidence preservation and invalid nullable-pair refusal pass; both schema comparisons are zero. Canonical schema/roles are unchanged by Phase 7, so no new cloud migration is needed.

Checks:
- test:lan-billing: 5 PASS; exact cents, revisions/idempotency, historical fee, forbidden roles/rate revisions/full discounts, unfinished visits and actual registration draft IDs. An earlier assertion expected Decimal wire formatting to retain a trailing zero; corrected to compare exact cents while preserving the original prepared bytes.
- test:lan-cash: 8 PASS; see impl-16. Clinical/registration/migration combined run: 10 PASS. Queue/access/journal plus the forward migration run: 6 PASS. Full server unit glob: 143 PASS.
- Build, both Prisma validations, LAN client generation, guarded cloud/LAN migrated-schema comparisons and git diff --check PASS. Full lint reports four undefined browser globals in the untouched tests/browser/patient-payment-history.test.mjs; remaining full lint scope passes with that file excluded. No clean-HEAD confirmation of that untracked unrelated file was possible.
- Built test:e2e:lan: 1 PASS across four prepared devices, including post bill, exact discount/services, lost cash response/status recovery, shared read-only recorded cash, diagnosis/completion and OPD drafts. Synthetic screenshot output/lan-phase7/recorded-cash.png inspected. PWA regression: 3 PASS.

Browser fixture adjustment: longer four-context runs previously paused under their single loopback IP's shared rate budget. Only the synthetic test server now trusts its loopback test proxy and assigns separate documentation-only LAN addresses to prepared contexts; production proxy/rate-limit configuration is unchanged. The test asserts no HTTP 429. The post-cash UI assertion now waits for the asynchronous snapshot instead of inspecting an earlier render. No safety assertion or production access control was removed.

Independent review remains pending, including earlier Plan 9 closure/Plans 10–14 review. Physical TLS/device/Clerk, performance, restricted runtime DB role, power-loss and backup restore qualification remain Phase 10. Root database-dependent suites and live Clerk E2E were not run against the ordinarily configured database. No browser PHI outbox/cache was introduced; no real database migration, release enablement, commit, push or deployment. Canonical application/synchronization remains Plans 17–21.
