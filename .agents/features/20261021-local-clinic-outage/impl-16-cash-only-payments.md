---
artifact: implementation
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: ready-for-review
risk: high-risk
---

Authorization: the user's Phase 7 request; approved real-clinic scope is full positive cash with original paper receipt series/book and number. Skills: sdd-implement, lean-build, migration. Independent review is pending, not self-approved.

Review unit A: billing/cash.js joins existing signed-device/session/role, expiry, clock, scope/epoch/ownership locks and optimistic revisions. Cash evidence, exact bill revision/amount, bill freeze, immutable encrypted operation and durable command receipt commit atomically. Original collector/device, trusted server collection time and paper values are retained. Receipt uniqueness is hospital/normalized-series/normalized-number across all retained local scopes/epochs; original values are never renumbered. The server-owned hospital key is eopd-balayan-bayview, consistent with this single-hospital app. A separate lan-cash:<server UUID>:<operation UUID> external reference is retained for future canonical mapping. This local index cannot by itself establish cloud-wide uniqueness before Plan 20 reconciliation.

Review unit B: LocalBilling exposes full cash only for an eligible posted bill, requires paper fields and physical-cash acknowledgment, then shows Cash recorded locally/awaiting reconciliation. A stable operation identity/status lookup resolves a lost reply before another action; unsaved input stays transient and is not a browser financial outbox. Captured amounts and paper originals become read-only. There are no gateway/cancellation/refund/partial/zero/full-discount controls or generated official cloud receipts.

Review unit C: cash integration and shared-browser proofs. Final test:lan-cash: 8 PASS: concurrent devices produce one settlement; exact retry/changed payload/recovered receipt and receipt lookup after sealing; normalized receipt reuse across different bills rolls back the second bill; immutable cash/bill guards; unposted/partial/over/zero/noncash/stale-version/expired access and forbidden roles; injected journal-storage failure leaves the posted bill intact without partial cash/receipt; active QR, uncertain checkout, paid source, foreign doctor rate and inconsistent financial totals all refuse cash and bill changes. An initial foreign-doctor synthetic fixture omitted a mandatory terms field; corrected the fixture and reran all eight successfully.

Built test:e2e:lan: 1 PASS: real authenticated synthetic requests across secretary/secretary/doctor/OPD browsers, exact PHP100.25 bill, paper originals, deliberately lost committed cash reply with status recovery, one capture, cross-device frozen bill, no unauthorized diagnoses/drafts, no external Clerk/CDN request and no clinical socket payload. Synthetic screenshot inspected. Shared billing verification/migration results and lint limitation are recorded in impl-15. Ordinary PWA regression: 3 PASS.

Database impact: the two additive LAN migrations listed in impl-15 persist bill versions and cash evidence plus restrictive uniqueness, exact-amount FK and immutability guards. Both schemas and zero migrated-schema comparisons pass; old queue/journal preservation passes. No new canonical fields/roles are introduced in this phase, so no additional cloud migration is required. Testing migrated only guarded disposable loopback eopd_lan_test_* databases.

No claim of actual disk/power/crash recovery qualification is made: transactional storage failure, response loss and service receipt reconstruction are the automated evidence. Plan 20 still owns canonical financial application/conflict handling; Plan 21 owns cash totals/review, Plan 22 owns installation/backup/restore/performance qualification. Earlier independent review gaps remain. The feature stays disabled; no actual clinic migration, commit, push, deployment, financial collection or production record mutation occurred.
