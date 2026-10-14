# Prompts: Administrator and OPD Staff staging sign-in

Run the doctor before implementation. This high-risk hosted trial needs a separate review.

## Plan 1

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261012-supabase-staging-personnel-signin/plan-1-personnel-signin.md
```

Then in a separate reviewer session:

```text
/sdd-review .agents/features/20261012-supabase-staging-personnel-signin/plan-1-personnel-signin.md
```

After a pass, commit only if the user explicitly requests it:

```text
/sdd-ship .agents/features/20261012-supabase-staging-personnel-signin/plan-1-personnel-signin.md
```
