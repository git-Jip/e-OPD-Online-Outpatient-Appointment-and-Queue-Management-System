---
artifact: checklist
schema: 1
feature: 20261012-supabase-staging-personnel-signin
revision: 1
status: pass
risk: high-risk
---

# Quality checklist: staging personnel sign-in

- Feature: `.agents/features/20261012-supabase-staging-personnel-signin/spec.md`
- Spec revision: 1
- Reviewed by: analyst/planner session, 2026-10-12

## Requirement quality

- [x] Problem is evidenced by the approved Patient trial and current account-creation code.
- [x] D1-D6 have stable IDs, user decisions, and reasons.
- [x] AC1-AC12 state observable outcomes or explicit stop behavior.
- [x] Doctor, Secretary, queue, delivery, documents, production, and code changes are excluded.
- [x] Security, privacy, accessibility, performance, observability, and rollback are addressed.

## Consistency

- [x] Plan 1 uses spec revision 1 and the prior Patient trial as its dependency.
- [x] Every AC maps to exactly one task in Plan 1, with a named manual or read-only proof.
- [x] The plan preserves personnel MFA and accepted project decisions.
- [x] The data boundary, partial-write stop, and retained fixture are explicit in `design.md`.
- [x] Broad integration suites are excluded from hosted staging because they create unrelated fixtures.

## Result

- Verdict: pass for planning; no hosted operation or identity check has yet run.
- Finding: Both creation paths stamp `termsAcceptedAt` without checking current Clerk acceptance. Plan 1 therefore requires an independent consent preflight and stops before either write if it cannot prove current acceptance. This is a trial safeguard, not a claim that product code enforces consent for personnel creation.
