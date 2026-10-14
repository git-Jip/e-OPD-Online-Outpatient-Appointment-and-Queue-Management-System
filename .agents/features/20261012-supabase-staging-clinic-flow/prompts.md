# Prompts: staging clinic flow trial

## Plan 1: Doctor, Secretary, appointment, and queue

After user approval of plan-1-clinic-flow.md:

    pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
    /sdd-implement .agents/features/20261012-supabase-staging-clinic-flow/plan-1-clinic-flow.md

Then obtain independent review:

    /sdd-review .agents/features/20261012-supabase-staging-clinic-flow/plan-1-clinic-flow.md

Do not run /sdd-ship unless the user separately asks for a commit. Do not push or deploy as part of this trial.
