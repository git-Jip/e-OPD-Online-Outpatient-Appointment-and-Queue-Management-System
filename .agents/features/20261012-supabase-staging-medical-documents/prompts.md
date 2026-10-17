# Prompts: Private medical documents on Supabase staging

This is a high-risk hosted trial. Plan 1 is historical and was reviewed with changes requested. Begin the bounded follow-up only after Plan 2 is approved. Use the current worktree and inspect the feature folder, not chat history.

## Historical Plan 1: Private document staging trial

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Feature 20261012-supabase-staging-medical-documents -AllowProjectTemplate
/sdd-implement .agents/features/20261012-supabase-staging-medical-documents/plan-1-document-trial.md
```

Its first independent review is recorded in `review-1-document-trial.md`.

## Plan 2: Protected document boundary proof

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Feature 20261012-supabase-staging-medical-documents -AllowProjectTemplate
/sdd-implement .agents/features/20261012-supabase-staging-medical-documents/plan-2-protected-boundary-proof.md
```

Then request a fresh independent reviewer for read-only review:

```text
/sdd-review .agents/features/20261012-supabase-staging-medical-documents/plan-2-protected-boundary-proof.md
```

Do not run `/sdd-ship` unless the user separately requests a commit.
