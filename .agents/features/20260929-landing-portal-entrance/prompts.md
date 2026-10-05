# Prompts: Landing portal entrance recovery review

The current contract is [spec.md](spec.md), revision 2, approved by the user
on 2026-10-05. Seven plans were built against revision 1 and then revalidated
against revision 2. The user approved the revalidated plans 1-7 on 2026-10-05.
Their implementation reports retain the original revision
and measurements as historical evidence; they are not fresh review results.

The current next step is independent review, in plan order. Plan 1 owns
AC1-AC7 and AC9. Plan 7 owns final AC8 under D10. Plans 2-6 provide
regression and intermediate implementation evidence. In particular, U8 in
plan 6 grew the public header; U10 in plan 7 subsequently reduced it and
removed the adjacent `e-OPD` label. The final header is the plan 7 version.

## Before each review

Read `AGENTS.md`, the current spec, all seven plans, and the relevant
`impl-N-*.md` report. Inspect the current code and real feature diff. The
recovery worktree also holds unrelated feature work, so identify changed
files by feature before attributing them to this one. Run current checks in
the review session; do not treat historical implementation-report results as
fresh passes.

The original 2026-10-04 handoff recorded that `pwsh` was absent and the doctor
had one `project.md` placeholder failure in that earlier checkout. That is
historical, not an expected result in this recovery worktree. Run the doctor
and record its actual output:

```text
powershell -NoProfile -File scripts/sdd-doctor.ps1 -Path . -Feature 20260929-landing-portal-entrance
```

Review AC8 against the final scope: supplied full logo in the public header,
sign-in header, dashboard sidebar and PWA offline screen; smaller public
header with no duplicate `e-OPD` label; PWA update toast keeps its compact
mark. Confirm the six modules' page content, palette, typography, status
styling and workflows are unchanged. The plan 7 implementation report says
the signed-in sidebar and offline screen were not visually verified; the
reviewer must either check them or report that limit.

## Review prompts, in order

Use a separate reviewer session or fresh reviewer agent from the implementer.
Each block is a prompt for one plan's review.

### Plan 1 — Portal entrance layout

```text
/sdd-review .agents/features/20260929-landing-portal-entrance/plan-1-portal-entrance-layout.md
```

### Plan 2 — Apple craft

```text
/sdd-review .agents/features/20260929-landing-portal-entrance/plan-2-apple-craft.md
```

### Plan 3 — Asymmetric hero

```text
/sdd-review .agents/features/20260929-landing-portal-entrance/plan-3-asymmetric-hero.md
```

### Plan 4 — Three tiles

```text
/sdd-review .agents/features/20260929-landing-portal-entrance/plan-4-three-tiles.md
```

### Plan 5 — Mobile pass

```text
/sdd-review .agents/features/20260929-landing-portal-entrance/plan-5-mobile-pass.md
```

### Plan 6 — Real logo in public header

```text
/sdd-review .agents/features/20260929-landing-portal-entrance/plan-6-real-logo-header.md
```

### Plan 7 — Logo in named app chrome; final AC8 owner

```text
/sdd-review .agents/features/20260929-landing-portal-entrance/plan-7-logo-app-chrome.md
```

If a review requests changes, apply `/sdd-implement` to that plan and use a
fresh reviewer for the next round. Preserve the historical implementation
reports and add a factual repair report. Do not mark a plan shipped from this
file; committing or pushing requires a separate user request.
