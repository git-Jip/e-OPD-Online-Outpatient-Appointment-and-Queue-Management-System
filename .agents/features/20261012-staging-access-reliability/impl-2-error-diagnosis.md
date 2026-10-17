---
artifact: implementation
schema: 1
feature: 20261012-staging-access-reliability
revision: 1
status: ready-for-review
risk: high-risk
---

# Implementation 2: Sign-in and upload diagnosis

- Plan: `plan-2-error-diagnosis.md`
- Part: all diagnostic phases
- Date: 2026-10-12
- Spec revision: 2

## Summary

The bounded staging trial reproduced the Doctor sign-in's generic error: `POST /api/auth/clerk/sync` returned HTTP 500 once, then HTTP 200 on one state-checked retry and opened the correct Doctor dashboard. The one DEMO replacement upload returned HTTP 201; its follow-up GET returned HTTP 200 and the page showed success. The prior misleading upload error did not recur, so no product fix is claimed.

## Files changed

| File | Change |
| --- | --- |
| `impl-2-error-diagnosis.md` | Records the staging evidence, limits and cleanup state. |
| `.agents/state/tasks.md` | Tracks the Plan 2 diagnostic state. |

No product source, tracked configuration, migration, or secret file was edited for this plan. The already modified Supabase documentation and separate untracked medical-document feature were not changed in this plan.

## Diagnostic evidence

- The fixed-target preflight checked the staging project, database CA fingerprint, TLS certificate and hostname, 42 migrations, private `e-opd-medical-requests` bucket, exact existing Doctor and Administrator Clerk development identities with current Terms acceptance, existing unreleased DEMO request and one current object, inactive PHP 1 DEMO rule, and zero pending/processing SMS. The trial server ran with PhilSMS, SMTP and PayMongo unset.
- Before the Doctor sign-in failure, three sanitized auth-sync requests had returned HTTP 200. The failed Doctor auth-sync returned HTTP 500 in 5,662 ms; one retry returned HTTP 200 in 4,808 ms and the browser displayed `Demo StagingDoctor` in the Doctor workspace. The staging readback still showed the same unreleased/unpaid request before retry.
- The accumulated server stderr contained Prisma `P1001`, but this tag was present **before** the failed Doctor request. It is evidence that a database connection error occurred during the trial, **not** proof that it caused this exact HTTP 500. The exact failing operation, network/pooler mechanism and safe product fix remain undetermined. No role mismatch or MFA bypass was observed.
- The exact follow-up request started `READY_FOR_RELEASE` and `UNPAID`, with one referenced private object and two in-app notices. The Doctor selected one 626-byte DEMO-only PDF and clicked upload once. The document POST returned HTTP 201 in 3,353 ms; a subsequent request-list GET returned HTTP 200 in 1,143 ms. The page showed the new DEMO filename and success message. A read-only database/Storage check found the new upload time, exactly one object under the request, the referenced object present, `READY_FOR_RELEASE`, `UNPAID`, PHP 0 paid, and three in-app notices. No retry or second upload occurred.
- The previous false-looking upload error was not reproduced. A later list refresh could display an error after a committed upload because `loadRequests` writes its own error state, but this is only a code-level hypothesis; the prior HTTP outcome was not retained. No product code was changed on that basis.
- The exact temporary price rule was activated through the Administrator UI and read back, then deactivated through the same UI. Final staging readback: rule inactive, bucket private, one referenced request object, request unpaid and unreleased, zero pending/processing SMS. The Administrator signed out; the owned local API, client and helper processes stopped and ports 4001, 5175 and 64006 had no trial listeners.

## Deviations and remaining cleanup

- A first attempt to save the DEMO rule opened a Clerk challenge in a different browser tab. That attempt was cancelled and readback confirmed no write; the same exact rule was then saved through the user's signed-in tab after verification.
- Automatic approval review rejected agent deletion of two files under Windows Temp: `eopd-signin-upload-diagnosis.mjs` and `DEMO-staging-medical-E.pdf`. The user deleted both through File Explorer. A read-only check confirmed both original paths absent; the helper was already stopped and its source had no embedded credentials. No credential or test PDF was added to Git.
- Broad fixture-writing tests and cloud deployment were outside this diagnostic plan. Hosted Secretary isolation from Plan 1 remains pending a distinct, verified, unlinked disposable Doctor identity.

## Checks actually run

| Check | Result |
| --- | --- |
| `npm run lint` | Exit 0. |
| `npm run build` | Exit 0; existing large-chunk advisory. |
| `npm run db:validate` with a nonconnecting dummy URL | Exit 0; schema valid. |
| `scripts/sync-skills.ps1 -CheckOnly` | Exit 0; indexed 11 skills. |
| `git diff --check` | Exit 0; only CRLF warnings on already dirty task index and Supabase docs. |
| Trial listener check | No listeners on 4001, 5175 or 64006 after stopping only the owned processes. |
| Exact Temp cleanup check | Both original temporary file paths absent after the user's File Explorer deletion. |

## Manual checks

- Done: exact staging preflight, guarded role sign-ins, one failed auth-sync and one successful retry, correct Doctor role, one DEMO upload with HTTP/UI/state correlation, final private-object and SMS readback, DEMO rule deactivation, sign-out, process stop, and verified user deletion of both Temp files.
- Not done: a separate Administrator audit-trail entry check for the DEMO rule update; the UI state and direct read-only rule state were verified, but the audit-trail screen was not inspected. Cause-specific product repair remains open because no exact mechanism was established. Hosted Secretary cross-Doctor proof remains pending the Plan 1 identity prerequisite.

## Notes for reviewer

- Do not mark either intermittent symptom fixed. The sign-in HTTP 500 is reproduced; `P1001` is temporally uncorrelated. The upload false toast is not reproduced.
- Review the one-upload/no-duplicate evidence and verified Temp cleanup before assigning a verdict. Do not repeat the live staging upload or create another document to review this report.
- Expert skills applied: `investigate-first`, `verify-and-stop`, `migration`, and `sdd-implement`.

## Outcome metrics

- Lead time: not measured.
- Spec changes after diagnostic implementation began: 0.
- Review rounds: 0.
- Automated acceptance coverage: no new automated tests; no product code changed.
- Escaped defects: sign-in HTTP 500 reproduced; upload false toast unresolved.
