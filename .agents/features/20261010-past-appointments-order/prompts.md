# Prompts: Past appointments ordered by visit date

## Plan 1: Order patient history by visit date

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path . -Feature 20261010-past-appointments-order
/sdd-implement .agents/features/20261010-past-appointments-order/plan-1-visit-order.md
```

Then obtain an independent review:

```text
/sdd-review .agents/features/20261010-past-appointments-order/plan-1-visit-order.md
```

After a pass and on the user's commit/push request:

```text
/sdd-ship .agents/features/20261010-past-appointments-order/plan-1-visit-order.md
```
