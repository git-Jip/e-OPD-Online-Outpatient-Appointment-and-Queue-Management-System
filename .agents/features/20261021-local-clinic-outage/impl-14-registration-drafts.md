---
artifact: implementation
schema: 1
feature: 20261021-local-clinic-outage
revision: 1
status: ready-for-review
risk: high-risk
---

Authorization: the user's Phase 6 request covers this slice of approved spec revision 1. Skills: sdd-implement, lean-build, migration. No spec, plan or independent review verdict was edited.

Review unit A: LocalRegistrationDraft plus immutable encrypted LocalRegistrationDraftRevision records, creator/author/device/time, strict existing patient-field validation and optimistic revision. Draft identity is separate from patient/visit identity. Every save and correction joins the existing proof, authority, clock, epoch, journal and receipt transaction; failure rolls everything back. Review unit B: OPD-only shared-server draft form/list, durable reopen, explicit unsaved/saved/awaiting-cloud labels, lost-response callback and UI tests. Existing NewWalkInPatientFields are extracted without changing the ordinary online form flow. Form memory is bound to the prepared account/scope/epoch and cleared on explicit device locking.

New registrations never enter prepared patient lookup, arrival, walk-in queues, diagnosis or completion/billing eligibility. Unsupported bill commands are refused; local billing endpoints belong to Phase 7 and are not claimed as implemented here. Only prepared OPD staff receive draft identities or content. No invitation/account connection or canonical patient creation is exposed. Revisions preserve earlier encrypted demographics. New-patient duplicate checking and patient-only cloud import remain Plan 18.

Migration: server/prisma/lan/migrations/20261021230000_local_registration_drafts. Adds draft/header revision tables, scope/epoch relationships, unique revision identities, deferred journal references and immutable revision/bounds guards. It is additive and was applied only to disposable loopback eopd_lan_test_* databases. Both schemas validate, LAN client generation passes, migrated database/schema diffs are zero, and the clinical migration test proves existing queue/evidence preservation. Existing cloud fields and roles require no cloud migration.

Checks:
- npm --prefix server run test:lan-registration-drafts: 2 PASS: save/reopen/correct, encrypted retained revisions, exact retry/receipt, role/device isolation, draft identity refusal by downstream commands, strict demographics and injected journal-storage rollback without partial rows.
- npm --prefix server run test:lan-clinical: 5 PASS. Earlier shared transaction/queue regressions: 6 PASS. Server unit glob: 141 PASS.
- npm run test:e2e:lan: 1 PASS across secretary/secretary/doctor/OPD contexts: registration save, reload/reopen, correction, storage failure with retained unsaved fields and disabled retry, no partial revision/journal, no unauthorized clinical/draft content, no external Clerk/CDN request or PHI socket event. Synthetic screenshots inspected.
- Device browser: 3 PASS on isolated unchanged rerun; ordinary cached PWA: 3 PASS. A prior concurrent device run had one browser-launch timeout, recorded in impl-13.
- Build, both Prisma validations and whitespace check PASS. Full lint is blocked by four unrelated payment-history test errors; excluding that untouched file, the full remaining lint scope passes.

Independent review and real installation/pilot qualification remain pending. Root tests using the ordinarily configured database or live Clerk were not executed. No browser patient outbox or clinical cache was added; unsaved fields remain transient. No actual patient data, production migration, release flag enablement, commit, push or deployment.
