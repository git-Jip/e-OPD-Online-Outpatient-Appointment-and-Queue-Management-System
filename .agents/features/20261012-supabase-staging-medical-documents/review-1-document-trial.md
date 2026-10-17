---
artifact: review
schema: 1
feature: 20261012-supabase-staging-medical-documents
revision: 1
status: changes-requested
risk: high-risk
---

# Review 1: Private document staging trial

- Plan: `plan-1-document-trial.md`
- Spec: `spec.md`, revision 1
- Reviewer: fresh independent reviewer agent, 2026-10-12
- Independent from implementation: yes; this reviewer made no staging or product-code changes
- Baseline: `90802bd57636eacdb611f77179f0b3571e139845`
- Diff scope: new, untracked `.agents/features/20261012-supabase-staging-medical-documents/` artifacts and this feature's line in `.agents/state/tasks.md`. The two dirty Supabase documentation files predate this review and are outside its scope. No application code, schema, or migration diff belongs to this feature.

## Round 1 (2026-10-12)

- Scope reviewed: all of Plan 1 and the real working-tree state
- Verdict: **changes-requested**. The released fixture and cleanup are reported as complete, but three required access or payment-boundary observations were not made.
- Review method: source/spec/plan/report and local checks. I did not reopen Supabase staging, use credentials, repeat a hosted write, or independently inspect hosted rows. Hosted outcomes below are based on the implementer's recorded readbacks; they are not an independent staging readback.
- Decisions: D1-D7 and accepted payment/release reverification ADR 0001 are not contradicted by the repository diff. D7 explicitly defers cross-assignment Secretary proof. No schema migration was needed because this verification-only plan changed no persisted structure.
- Expert skills: `sdd-review` workflow. No non-workflow skill in the repository's skill index matches this staging verification review; `document-module` applies to `docs/modules/` documentation work, not this trial.

### Checks run by this reviewer

| Command | Result |
| --- | --- |
| `git status --short --branch`; `git diff -- .agents/state/tasks.md`; inventory of the untracked feature folder | Exit 0; branch `SupabaseMigration`; only this feature's task line and new artifact folder are in scope. The two pre-existing Supabase documentation edits were preserved. |
| `git diff --check` | Exit 0; CRLF conversion warnings on already edited files. |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; existing >500 kB bundle warning. |
| `npm run db:validate` with a nonconnecting dummy `DATABASE_URL` | Exit 0; Prisma schema valid. |
| `scripts/sync-skills.ps1 -CheckOnly` | Exit 0; 11 skills indexed. |
| `scripts/sdd-doctor.ps1 -Feature 20261012-supabase-staging-medical-documents -AllowProjectTemplate` | Exit 0; 0 failures, 0 warnings. |
| Global `scripts/sdd-doctor.ps1` | Exit 1; 106 failures, 33 warnings in historical features; no finding for this feature. |
| Global `scripts/validate-artifacts.ps1` | Exit 1; 12 invalid-status findings in other historical features; no finding for this feature. |
| Medical-document integration/E2E suites | Not run: they create fixtures and no separate disposable local database was available. They were not aimed at hosted staging. Existing `server/tests/integration/secretary-medical-requests-flow.test.js:618-635` contains unpaid-release and pre-release download assertions, but a test that was not run is not a passing check. |

### Acceptance

| Criterion | Result | Evidence and limit |
| --- | --- | --- |
| AC1 | Reported met | Fixed staging target, verified TLS, 42 migrations, private bucket, identity and outbox baseline in `impl-1-document-trial.md:34`; not independently re-read here. |
| AC2 | Partial | One request was visible to assigned roles and absent from the owner's mailbox before release (`impl-1-document-trial.md:35`). The planned pre-release authenticated download refusal was not observed. |
| AC3 | Reported met | Assigned approval, Doctor MFA and upload reverification in `impl-1-document-trial.md:36`. |
| AC4 | Reported met | A/B/removal/C metadata and object-count readbacks in `impl-1-document-trial.md:37`; no independent Storage inventory in this review. |
| AC5 | **Not met** | No Doctor release attempt while unpaid (`impl-1-document-trial.md:38`). `server/src/services/medicalRequestService.js:845-850` contains a 409 guard, but code inspection does not prove the required staging outcome. |
| AC6 | Reported met | PHP 1.00 subtotal and discount, PHP 0.00 due and paid, `FULL_DISCOUNT`, `VERIFIED`, and null gateway fields in `impl-1-document-trial.md:39`. |
| AC7 | Reported met | One released mailbox item and 626-byte owner download with matching SHA-256 in `impl-1-document-trial.md:40`. |
| AC8 | **Not met** | Second distinct Patient registration, empty mailbox, and zero ownership join were observed, but no direct authenticated request or response (`impl-1-document-trial.md:41`). `server/src/services/medicalRequestService.js:886-905` scopes the lookup, but that is not an observed denial. |
| AC9 | Reported met | Private bucket, one object and zero pending/processing SMS in `impl-1-document-trial.md:42`; service key and disabled providers reported server-only. |
| AC10 | Reported met, with audit gap | Released fixture retained, exact PHP 1 rule inactive, Admin signed out, and trial listeners stopped (`impl-1-document-trial.md:43,48,68`). SQL cleanup bypassed the app audit path, and the planned audit inspection result is absent. |

### Traceability

| Task | Result | Test or manual evidence |
| --- | --- | --- |
| T1.1 | Reported met | `impl-1-document-trial.md:34,42`; fixed-target preflight and isolation. |
| T1.2 | Partial | `impl-1-document-trial.md:35-36`; request/approval observed, pre-release API refusal missing. |
| T1.3 | Partial | `impl-1-document-trial.md:37-38`; object lifecycle observed, unpaid-release attempt missing. |
| T1.4 | Partial | `impl-1-document-trial.md:39-41`; settlement and owner download observed, other-Patient direct denial missing. |
| T1.5 | Partial | `impl-1-document-trial.md:43,48,64-69`; cleanup reported, audit outcome not recorded. |

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | major | Pre-release download denial was inferred from an empty mailbox; the plan required an authenticated download request. | `impl-1-document-trial.md:35`; `plan-1-document-trial.md:50` | Obtain a real owner request before release on an approved disposable fixture, record status and absence of bytes/Storage URL, or mark AC2 unmet. The current request is already released, so a new hosted fixture needs a revised, approved plan. |
| F2 | major | The Doctor never attempted release while the bill was unverified, so AC5's refusal and unchanged status were not observed. | `impl-1-document-trial.md:38`; `plan-1-document-trial.md:53` | On an approved unpaid disposable fixture, make exactly one authenticated Doctor release request, record the 409 response and unchanged state before settlement. Do not use the already released request or silently create another staging request. |
| F3 | major | The second Patient's empty mailbox and ownership query do not prove that a direct document request is denied. | `impl-1-document-trial.md:41`; `plan-1-document-trial.md:60` | With the distinct second Patient signed in, request the existing released document through the protected API; record only status/response shape and confirm no bytes or signed URL. Do not disclose tokens. |
| F4 | minor | The temporary rule was deactivated with direct SQL, bypassing application audit, and the plan's audit-trail inspection result was not recorded. | `impl-1-document-trial.md:48`; `plan-1-document-trial.md:65` | Add a read-only audit check or explicitly document that no audit event can be expected for this SQL change. Preserve the existing deviation record; do not fabricate an app audit event. |
| F5 | minor | The first upload showed an error toast despite a successful backend write, a misleading result that could invite a duplicate retry. The cause remains unknown. | `impl-1-document-trial.md:47` | Track this as a separate focused product defect, investigate the response/refresh path, and verify corrected feedback on a disposable fixture under an approved fix plan. |

### Scope and safety

- No product-code or schema edit is present in the feature diff. Unrelated dirty Supabase documentation was not reviewed or altered.
- The review did not repeat any SMS, email, payment, document write, or database mutation.
- Remaining manual/operational proof: AC2 pre-release API refusal, AC5 unpaid-release refusal, AC8 second-Patient direct denial, and the audit outcome for SQL cleanup. Cross-assignment Secretary denial stays pending by approved D7.
- Next step: `/sdd-implement` fix round for the missing proof. Revise and obtain approval for any extra hosted fixture before creating it; AC8 can use the retained released fixture. Afterward request a fresh review round. Do not ship this plan on the present evidence.
