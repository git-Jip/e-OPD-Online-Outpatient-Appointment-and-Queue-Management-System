# Ship plan: getting `fullSystemPolishing` onto GitHub

Nothing in this document has been executed. It is a sequence to approve or
change, not a record of work done.

## Where the branch actually is

| | Count | Meaning |
| --- | --- | --- |
| `A ` | 173 | staged, untouched since |
| `AM` | 100 | staged, then edited again |
| `??` | 17 | never staged — the SDD artifacts, ADR 0001, and the new archive-feature source and test files |
| `M`/`MM` | 3 | tracked rules and state files |
| **Total** | **293** | |

Unstaged diff on top of the index: **103 files, 3013 insertions, 2365 deletions.**

`main` holds only the SDD starter kit (two commits). **The entire e-OPD
application has never been committed.** That one fact drives everything below.

## What this plan cannot do, and why

Clean per-feature commits are **not fully achievable**, because the work was
never committed as it went. Several files carry two or three concerns at once:

- `server/src/services/adminService.js` — the Clerk invitation `redirectUrl` fix
  **and** the `listArchives` filter removal
- `client/src/pages/common/PaymentWorkspacePage.jsx` — the branch-wide restyle
  **and** the `ModalLayer` stacking fix
- `client/src/pages/patient/PaymentPage.jsx` — the restyle **and** the
  payment-release feature
- ~60 client files carry the restyle on top of whatever else changed in them

`git add -p` is unavailable in this environment (interactive flags are not
supported), so a file is committed whole or not at all. Where a commit
unavoidably carries more than its subject, **the commit body must say so.**
That is the honest option; pretending otherwise would put a false history in
the repository.

---

## Phase 0 — Decisions. CLOSED 2026-10-03.

- [x] **0.1 — The five `requireReverification` removals: INTENDED.** Not an
      inference. `plan-1-remove-step-up.md:49` of
      `20261002-payment-release-reverification` specifies: "Remove
      `requireReverification` from doctor release and four doctor-secretary
      payment routes in `server/src/routes/doctorModuleRoutes.js`." One release
      plus four payment routes is exactly the five found, in exactly that file.
      `.agents/decisions/0001-...` is **accepted**, both plans of that feature
      reviewed **pass**, and `tasks.md` marks it **approved**. No longer a
      blocker; they ship as part of phase 5.
- [x] **0.2 — The remote: a new repository of its own.** `origin` points at
      `SEPANU1717/sdd-kit`, whose `main` is a 59-file reusable SDD starter kit
      (`README`: "sepanu-sdd — A drop-in kit for spec-driven development") with
      **zero application code**. A hospital system does not belong inside a
      toolkit other people clone. **Blocked on the user supplying the new
      repository URL** — the agent does not create repositories on the user's
      account.
- [x] **0.3 — Rename the branch before the first commit.** `fullSystemPolishing`
      describes a restyle; the branch carries an entire application. Renaming
      after a push means force-pushing or leaving a misleading branch behind.
      **Blocked on the user confirming the name.**

### What phase 0 still needs from the user

1. The URL of a new, empty repository for e-OPD.
2. The branch name. If the new repository is empty, `main` is the natural
   choice — this is the mainline of the application, not a side branch.

Until both arrive, phases 2-7 can still run **locally**: committing loses
nothing and makes the work recoverable. Only phase 8 needs the remote.
## Phase 1 — Safety sweep. Read-only.

- [ ] **1.1** Confirm `.env` is ignored on both sides. *(Checked 2026-10-02:
      `server/.gitignore:2` and `client/.gitignore:4` both ignore `.env`; no
      `.env` appears in `git status`.)*
- [ ] **1.2** Confirm no secret is in a tracked file. *(Checked: the only match
      is the `YOUR_...` placeholder in `server/.env.example`.)*
- [ ] **1.3** Re-run the sweep immediately before the first commit — the
      checks above are a snapshot, and `clerk.config.patch.json`,
      `.claude/launch.json` and the `.agents/**` artifacts all go up in this
      push.
- [ ] **1.4** Read `git diff --stat` once in full, so nothing lands unseen.

---

## Phase 2 — The application baseline

**This is one large commit and that is unavoidable.** It is the initial import
of an application that was never committed. Splitting it would mean inventing a
history that did not happen.

- [ ] **2.1** Commit the index as it stands — the 273 staged files, excluding
      nothing. Subject: an initial-import `feat:`, body stating plainly that
      this is the first commit of an app developed before version control was
      applied to it, and that later commits on this branch refine it.
- [ ] **2.2** Do **not** `git add` anything new in this phase. The point is to
      capture the staged snapshot as its own layer, so every later commit has a
      real baseline to diff against.

> After this, and only after this, the remaining 103 modified files become
> reviewable diffs rather than an undifferentiated blob.

---

## Phase 3 — The SDD artifacts

Documentation only. Zero runtime risk, and it gives every later commit something
to cite.

- [ ] **3.1** `.agents/decisions/0001-payment-release-reverification-exceptions.md`
      and `.agents/decisions/README.md`
- [ ] **3.2** The six feature folders under `.agents/features/`
- [ ] **3.3** `.agents/state/tasks.md`, this file, and
      `.agents/rules/project.md`
- [ ] **3.4** `.claude/launch.json`

Subject: `docs:`. One commit is fine; nothing here executes.

---

## Phase 4 — The branch-wide restyle

The largest behavioural-looking diff that is not meant to change behaviour.

- [ ] **4.1** Commit the client files whose unstaged change is restyle-only.
- [ ] **4.2** For files that also carry feature work — `PaymentPage.jsx`,
      `PaymentWorkspacePage.jsx`, `PatientDirectoryPage.jsx`, the admin pages —
      **hold them back** for their feature's own phase, and say in the commit
      body that the restyle for those files lands with the feature.
- [ ] **4.3** Verify: `npm run lint` and `npm run build` after staging, before
      committing.

Subject: `style:` or `refactor:`. Body must state that no behaviour was intended
to change and that review 3 verified this for the extracted directory
components.

---

## Phase 5 — `20261002-payment-release-reverification`

- [ ] **5.1** Its plan-1 and plan-2 changes: the step-up removal and the
      same-tab checkout, including `PaymentPage.jsx`.
- [ ] **5.2** `doctorModuleRoutes.js` — **this is where the five
      `requireReverification` removals land.** The commit body must name all
      five routes and cite ADR 0001. If phase 0.1 concluded they were
      unintended, restore them here instead and say so.
- [ ] **5.3** Cite the feature folder and ADR 0001 in the body.

Subject: `feat:`. This feature is reviewed and `approved` in `tasks.md`.

---

## Phase 6 — `20261002-patient-directory-archive`, per plan

Use `/sdd-ship` here rather than hand-rolled commits: it commits an approved
plan's work by explicit path, which is exactly the control this branch has
lacked throughout.

- [ ] **6.1** Plan 1 — `patientArchiveService.js`, `roleService.js`, the two
      directory services, validators, controllers, routes, the archive suite
- [ ] **6.2** Plan 2 — the return-visit hooks and the `restoreArchive` branch
- [ ] **6.3** Plan 3 — the directory controls and the extracted components
- [ ] **6.4** Plan 4 — the fix round, both rounds of it

**Precondition:** plan 4's fix round has **not** been re-reviewed, and the UI has
**never been run by anyone** (`manual-verification.md`). Shipping this feature
before that verification means publishing code whose user-facing half is
unproven. Phase 6 should wait for both.

---

## Phase 7 — The cross-cutting fixes

Each is small, independent, and belongs to no feature folder.

- [ ] **7.1** The PayMongo return-URL fix — `allowedOrigin.js`
      (`resolveClientOrigin`), `paymentService.js`, `patientController.js`
- [ ] **7.2** The Clerk invitation `redirectUrl` fix — `adminService.js`,
      `adminController.js`. **Note:** `adminService.js` also carries phase 6's
      `listArchives` change, so whichever phase commits it second gets a clean
      diff and whichever is first carries both. Say which in the body.
- [ ] **7.3** `scripts/tunnel.mjs` — restoring the local hostname on shutdown
- [ ] **7.4** The `patient-flow.test.js` time-of-day flake — the hardcoded
      `22:45` that collided with the derived slot between 22:31 and 22:35

Subject: `fix:` each.

---

## Phase 8 — Push

- [ ] **8.1** Full battery green on the final tree: `npm run lint`,
      `npm run db:validate`, `npm run build`, `npm run test` (19 suites),
      `npm run test:e2e`
- [ ] **8.2** `git log --oneline` read end to end — does the history tell the
      truth about what happened?
- [ ] **8.3** Push the branch. **Not** to `main`.
- [ ] **8.4** Open a PR describing what is verified and what is not. The
      unverified UI and AC11 belong in the PR body, not discovered by a
      reviewer.

---

## Ordering

Phases 2 and 3 can run as soon as phase 0 clears — they publish nothing
unverified. Phase 4 is low risk. **Phase 6 is the one that should wait**, on the
re-review and the manual verification. Phase 5 depends on the answer to 0.1.

If you want something on GitHub sooner, phases 0→2→3 give you the application
and its decision record under version control, which is the thing most worth not
losing, without committing to anything about the archive feature.

## What I will not do without being told

Commit, push, rename the branch, change the remote, or `git add` anything. Every
box above is unticked.
