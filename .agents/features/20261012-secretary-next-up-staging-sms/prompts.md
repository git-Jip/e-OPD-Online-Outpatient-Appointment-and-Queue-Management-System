# Prompts: Secretary next-up correction and controlled staging SMS

## Plan 1: dashboard and SMS

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Feature 20261012-secretary-next-up-staging-sms -AllowProjectTemplate
/sdd-implement .agents/features/20261012-secretary-next-up-staging-sms/plan-1-dashboard-and-sms.md
```

After implementation, have an independent reviewer inspect the diff and recorded hosted evidence without repeating the SMS:

```text
/sdd-review .agents/features/20261012-secretary-next-up-staging-sms/plan-1-dashboard-and-sms.md
```

Do not commit or push unless the user requests shipping in a later turn.
