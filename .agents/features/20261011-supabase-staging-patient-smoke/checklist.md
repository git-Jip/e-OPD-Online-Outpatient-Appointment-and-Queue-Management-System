---
artifact: checklist
schema: 1
feature: 20261011-supabase-staging-patient-smoke
revision: 1
status: draft
risk: high-risk
---

# Quality checklist: Patient profile trial against Supabase staging

- Feature: `.agents/features/20261011-supabase-staging-patient-smoke/spec.md`
- Spec revision: 1
- Reviewed by: implementing session, 2026-10-11

## Requirement quality

- [x] Problem is evidenced by the repository and the reviewed staging rehearsal.
- [x] Decisions D1-D6 have stable IDs and reasons.
- [x] AC1-AC6 are observable through connection, environment, UI, and aggregate row checks.
- [x] Out-of-scope work is explicit.
- [x] Security, privacy, accessibility, performance, observability, and rollback are addressed.

## Consistency

- [x] Plan 1 uses spec revision 1.
- [x] AC1-AC6 each map to one task in Plan 1.
- [x] Plan 1 follows D1-D6 and does not conflict with accepted ADRs 0001-0002.
- [x] Dependencies and stop points are explicit in Plan 1 and `design.md`.
- [x] Each AC has a targeted read-only, environment, UI, or aggregate-count proof.

## Result

- Verdict: pass for specification and plan quality; user approval of Plan 1 pending.
- Findings: The reused Clerk account must enter staging through registration mode because sign-in alone cannot create its missing e-OPD user row. Stop if Clerk lacks verified email or legal acceptance. The app must prove verified database TLS before any write.
