# Prompts: staging assignment and reliability follow-up

Plan 2's bounded diagnosis has been reviewed. Plan 1 now allows one user-authorized Clerk Doctor invitation to the exact address supplied privately at action time, after target and duplicate checks. Each plan needs independent review. Neither plan authorizes a commit or push.

## Plan 1: Secretary isolation

```text
Run scripts/sdd-doctor.ps1 -Feature 20261012-staging-access-reliability -AllowProjectTemplate, then implement .agents/features/20261012-staging-access-reliability/plan-1-secretary-isolation.md against spec revision 3. Preflight the exact user-designated address and invitation redirect before one Doctor invitation, then let the recipient set their password privately. Use only fictional Supabase staging records. Record results in impl-1-secretary-isolation.md and request an independent review.
```

## Plan 2: error diagnosis

```text
Run scripts/sdd-doctor.ps1 -Feature 20261012-staging-access-reliability -AllowProjectTemplate, then implement .agents/features/20261012-staging-access-reliability/plan-2-error-diagnosis.md with the existing Doctor A fixture. Make one bounded DEMO upload, record sanitized failure evidence, and request an independent review. Keep Plan 1's hosted access proof open. Do not edit product code without a cause-specific approved fix plan.
```
