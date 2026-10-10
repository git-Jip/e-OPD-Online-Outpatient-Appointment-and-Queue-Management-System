# Prompts: Date context in personnel payment history

## Plan 1: Label dates in personnel payment history rows

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path . -Feature 20261010-staff-payment-history-date
/sdd-implement .agents/features/20261010-staff-payment-history-date/plan-1-history-row-date.md
```

Then obtain an independent review:

```text
/sdd-review .agents/features/20261010-staff-payment-history-date/plan-1-history-row-date.md
```

After a pass and on the user's commit/push request:

```text
/sdd-ship .agents/features/20261010-staff-payment-history-date/plan-1-history-row-date.md
```
