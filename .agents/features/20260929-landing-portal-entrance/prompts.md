# Prompts: Landing page -- portal entrance, not a brochure

Paste one block per new session, in order. Run the doctor before
implementation. Each step starts only after the previous one is reviewed.

This feature has one plan. Its two phases are a split point for review and
commit, not separate plans -- see the Phases section of the plan.

## Before you start (every session)

`pwsh` is not on PATH on this machine; Windows PowerShell runs the doctor.
Verified on 2026-10-04.

```text
powershell -NoProfile -File scripts/sdd-doctor.ps1 -Path . -Feature 20260929-landing-portal-entrance
```

Expect **exactly one** failure, which is pre-existing and not yours:

```text
FAIL: project.md still contains template placeholder: <!--
```

It comes from the empty Skill overrides table at
`.agents/rules/project.md:169`, and it is present in `HEAD` too. Any *other*
failure means something regressed -- stop and report it.

## Plan 1: Portal-entrance layout for the landing page

```text
/sdd-implement .agents/features/20260929-landing-portal-entrance/plan-1-portal-entrance-layout.md
```

Then in a new session:

```text
/sdd-review .agents/features/20260929-landing-portal-entrance/plan-1-portal-entrance-layout.md
```

After a pass:

```text
/sdd-ship .agents/features/20260929-landing-portal-entrance/plan-1-portal-entrance-layout.md
```

### Notes for the implementer

- The working tree, not the git index, is the baseline. All three touched files
  are `AM`: staged as added at their pre-redesign version, with the
  implemented-but-uncommitted output of `20260927-landing-minimal-orange` and
  `20260927-app-wide-apple-repaint` on top. Read the working-tree copy and
  build on it. Do not `git stash` and do not reconcile against the index.
- Copy `client/src/pages/LandingPage.jsx` and
  `client/src/components/navigation/PublicNavbar.jsx` to the scratchpad before
  editing. `git revert` is not a rollback path here -- nothing is committed.
- Three files may change, and no others:
  `client/src/pages/LandingPage.jsx`,
  `client/src/components/navigation/PublicNavbar.jsx`,
  `tests/e2e/landing-layout.spec.js` (new).
  `client/src/styles.css` must have a **zero-line diff** (AC8).
- The hero's second door is `Sign in`, lower-case `i`. `Sign In` collides with
  `tests/e2e/auth-smoke.spec.js:160`, which uses `exact: true`.

### Checks for this plan

```text
npm run lint
```

```text
npm run build
```

```text
npx playwright test tests/e2e/landing-layout.spec.js tests/e2e/auth-smoke.spec.js
```

```text
grep -rn "images.unsplash.com" client/src
```

```text
git diff --stat
```

`npm run test` and `npm run db:validate` do not apply: no server, test-suite or
Prisma file changes. Record that they were not run rather than claiming a pass.
`npm run build` emits a pre-existing >500 kB chunk-size **warning**; that is not
a failure.

## Plan 2: Apple craft pass over the portal-entrance layout

Plan 1 is built and `ready-for-review`. Plan 2 edits the same file, because the
user rejected plan 1's *look* while every acceptance criterion passed. It
centres the composition and turns the capability section into a white-tile bento
with line icons. It reverses no in-force decision.

```text
/sdd-implement .agents/features/20260929-landing-portal-entrance/plan-2-apple-craft.md
```

Then in a new session:

```text
/sdd-review .agents/features/20260929-landing-portal-entrance/plan-2-apple-craft.md
```

After a pass:

```text
/sdd-ship .agents/features/20260929-landing-portal-entrance/plan-2-apple-craft.md
```

### Notes for the implementer

- Two files may change, and no others:
  `client/src/pages/LandingPage.jsx` and `tests/e2e/landing-layout.spec.js`.
- `client/src/styles.css` must stay byte-identical. Its md5 is
  `e4281436f8a8de870613c3f5ee2fc2d2`. Every visual change is a Tailwind
  utility -- that is the user's decision U1, not a guideline.
- Do not edit `client/src/components/navigation/LineIcon.jsx`. Import it.
- Re-measure both doors at 1280x720 at the end of Phase 1, before building
  tiles. Centring is the one thing that can push them below the fold (AC2).
- Tiles are `bg-white` on the existing `bg-canvas-muted` band. Making them
  `bg-canvas-muted` renders them invisible; a test is included to catch that.
- Do not verify anchor scrolling in the in-app browser pane -- its viewport
  emulation does not clip, so working anchors look broken. Use Playwright.
- If plan 1 has not been reviewed by the time this lands, say so in the report:
  the reviewer will see both plans' changes in one diff.

### Checks for this plan

```text
npm run lint
```

```text
npm run build
```

```text
npx playwright test tests/e2e/landing-layout.spec.js tests/e2e/auth-smoke.spec.js
```

```text
md5sum client/src/styles.css
```

`npm run test` and `npm run db:validate` do not apply: no server, test-suite or
Prisma change. Record that they were not run.

## All in one session (optional)

Allowed: this is Standard risk and presentation only. An independent review is
still the gate -- a `/sdd-review` in the same session as the implementation does
not count, because the implementer never approves its own work.
