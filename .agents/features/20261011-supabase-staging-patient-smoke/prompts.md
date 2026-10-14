# Prompts: Patient profile trial against Supabase staging

The approved spec and plan are in this folder. Use the `SupabaseMigration` worktree. The plan requires an isolated staging configuration and a private password prompt. Do not copy the primary checkout's `.env` or place credentials in chat.

## Plan 1: Patient profile trial

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261011-supabase-staging-patient-smoke/plan-1-patient-profile-trial.md
```

Then in an independent review session:

```text
/sdd-review .agents/features/20261011-supabase-staging-patient-smoke/plan-1-patient-profile-trial.md
```

Commit only if the user explicitly requests it after a passing review:

```text
/sdd-ship .agents/features/20261011-supabase-staging-patient-smoke/plan-1-patient-profile-trial.md
```
