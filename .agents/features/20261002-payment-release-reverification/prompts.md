# Prompts: Remove extra verification from release and payments

Use the plan after the user approves it. Preserve unrelated staged and unstaged work on `fullSystemPolishing`.

## Plan 1: Remove extra verification on release and payments

```text
Read .agents/features/20261002-payment-release-reverification/spec.md, design.md, and plan-1-remove-step-up.md. The user authorized working in the existing dirty files while preserving their changes. Implement only the approved plan, run the listed checks, and write the implementation report. Do not commit, push, merge, or deploy.
```

Then request an independent reviewer in a separate session to review the same plan and real diff. Commit only if the user later explicitly asks.

## Plan 2: Keep PayMongo checkout in the current tab

```text
Read spec.md revision 2, design.md, plan-2-same-tab-checkout.md, and the Plan 1 review in .agents/features/20261002-payment-release-reverification/. Implement only the approved Plan 2 on the existing dirty checkout, preserving prior edits. Run the listed checks and write impl-2-same-tab-checkout.md. Do not commit, push, merge, or deploy.
```

Then request an independent reviewer in a separate session to review Plan 2 and its real diff.
