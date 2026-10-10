# Prompts: Discoverable mobile dashboard navigation

The plan requires user approval before implementation. Use the existing
`remaining-desktop-changes` worktree and preserve unrelated polish edits.

## Plan 1: Mobile tab bar scroll controls

After plan approval:

```text
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
/sdd-implement .agents/features/20261010-mobile-tabbar-discovery/plan-1-scroll-controls.md
```

Then request an independent review in a separate session or fresh reviewer:

```text
/sdd-review .agents/features/20261010-mobile-tabbar-discovery/plan-1-scroll-controls.md
```

Only if the user explicitly asks to commit after a passing review:

```text
/sdd-ship .agents/features/20261010-mobile-tabbar-discovery/plan-1-scroll-controls.md
```

Do not push unless the user explicitly requests it in that session.
