---
artifact: review
schema: 1
feature: 20261002-patient-directory-archive
revision: 1
status: changes-requested
risk: high-risk
---

# Review 3: Archived filter and archive/restore controls in the directory

- Plan: `plan-3-directory-controls.md`
- Spec: `spec.md`
- Reviewer: independent reviewer agent session, 2026-10-02
- Independent from implementation: yes. I did not write any of this code and
  edited no application file during this review.
- Baseline: **unavailable.** `HEAD` is `f53709b`, which does not contain
  `client/` at all (`git cat-file -e HEAD:client/src/pages/common/PatientDirectoryPage.jsx`
  → "exists on disk, but not in 'HEAD'"). The whole client tree is uncommitted,
  and the working tree also carries a large unrelated restyle across roughly 60
  client files. The closest thing to a baseline is the **staged** copy of
  `PatientDirectoryPage.jsx` (`git show :<path>`, 543 lines), which is itself
  uncommitted work. Attribution below says where I cannot prove authorship.
- Diff scope: working-tree unstaged diff over
  `client/src/pages/common/PatientDirectoryPage.jsx` (+376/−81 hunks, 761 lines
  final), `client/src/pages/doctor-secretary/SecretaryPatientsPage.jsx` (+9/−1),
  `client/src/pages/opd-staff/StaffPatientsPage.jsx` (+9/−1),
  `client/src/pages/doctor/DoctorPatientsPage.jsx` (+1),
  `client/src/services/doctorModuleService.js` (+12),
  `client/src/services/staffService.js` (+12). Totals from
  `git diff --stat`: 338 insertions, 81 deletions.

## Round 1 (2026-10-02)

- Scope reviewed: all of plan 3 (phases 1–3)
- Verdict: **changes-requested**

### Checks (run by the reviewer)

| Command | Result |
| --- | --- |
| `npm run lint` | **pass**, exit 0, no output. (`eslint client/src server/src server/scripts server/tests scripts tests playwright.config.js`) |
| `npm run build` | **pass**, exit 0. 276 modules transformed, built in 3.62 s. Emits the documented chunk-size warning (`dist/assets/index-BZNypWGi.js` 974.72 kB, gzip 258.96 kB) — `project.md` records this as expected and not a failure. PWA `generateSW` precached 12 entries. |
| `npm run test` | **not run by me** — deliberately skipped at the caller's instruction; the caller reports exit 0 for the full chain in their own session. I cannot vouch for it. |
| `npm run test:e2e` | **not run by me** — same; the caller reports 8 passed. I cannot vouch for it. |
| `npm run db:validate` | not run. Plan 3 touches no schema; `git diff` on `server/prisma/schema.prisma` is empty. |

There is no typecheck step in this repository and none was invented.

### Acceptance

Plan 3 claims AC3 and AC6. Every other criterion belongs to plans 1 and 2.

| Criterion | Met? | Evidence |
| --- | --- | --- |
| AC3 — Archived filter lists reason, archiver's name and date, on all three directories | **code-correct, runtime unproven** | Filter rendered unconditionally for all three modes: `client/src/pages/common/PatientDirectoryPage.jsx:583-604`, mounted at `:614-617` (secretary compact header) and `:644-647` (doctor/staff hero header). Detail line: `:335-341` reads `archive.archivedByName`, `archive.archivedAt`, `archive.reason`. Field names match what the server actually emits — `server/src/services/patientArchiveService.js:74-79` builds exactly `{ reason, archivedAt, archivedByName }`. Attached only under `view=ARCHIVED`: `server/src/services/doctorModuleService.js:1827,1839-1841`. Empty state reads as a good state: `:662-664` "No archived patients." No human has seen this render. |
| AC6 — doctor sees the filter and can open archived records, and gets **no** Archive or Restore control in the DOM | **met by construction; provable by reading** | `canArchive = Boolean(archivePatient && restorePatient)` at `:388`. The control is the only consumer of `canArchive` and is a ternary returning `null`, not a `disabled` attribute: `:673-691`. There are exactly three consumers of `PatientDirectoryPage` in the whole client (`DoctorPatientsPage.jsx:12`, `SecretaryPatientsPage.jsx:16`, `StaffPatientsPage.jsx:10`) and `DoctorPatientsPage` passes neither callback, so no code path can render it for a doctor. The filter itself is outside every conditional (`:583`), and the record button is unconditional (`:314`), so the doctor keeps both. Server side is ungated for reading: `server/src/routes/doctorModuleRoutes.js:73` registers `GET /patients` with no permission guard, and `view` is accepted by `doctorPatientQuerySchema` (`server/src/common/validators/doctorModuleSchemas.js:147`). |

### Traceability

| Task | Test/evidence | Result |
| --- | --- | --- |
| T3.1 row restructure, no nested button | `:302-374`. Container is a plain `<div>` (`:307`); the record `<button>` (`:314-370`) and `{action}` (`:371`) are **siblings**. No `<button>` is inside another `<button>` anywhere in the file. Both are real `<button type="button">`, so both are tab stops, and both get the global focus ring at `client/src/styles.css:255-261` (3 px outline, 2 px offset). | **met** |
| T3.2 `canArchive`; three callers | See AC6 above. Implemented as a derived boolean rather than the separate prop the plan named — the report declares this deviation and the observable behaviour is what the plan asked for. Accepted. | **met** |
| T3.3 client service calls | `client/src/services/doctorModuleService.js:64-75` (`POST /doctor/patients/:id/archive`, `POST /doctor/patients/:id/restore`); `client/src/services/staffService.js:32-43` (same under `/staff`). All four paths exist on the server: `server/src/routes/doctorModuleRoutes.js:79,86` and `server/src/routes/staffRoutes.js:42,48`. | **met (static)** |
| T3.4 archive dialog, required reason | `FormDialog` at `:697-751`; confirm disabled while `archiveReason.trim().length < 3` (`:741-744`), matching the server's `z.string().trim().min(3).max(500)` (`server/src/common/validators/doctorModuleSchemas.js:152-154`). `maxLength={500}` and `required` on the textarea at `:714-724`. | **met (static)** |
| T3.5 reverification wrapping | `useReverifiedAction` at `:390-391`; failures routed through `getSensitiveActionError` at `:469` and `:512`. | **met (static), but see F2** |
| T3.6 conflict handling by `code` | `describeArchiveFailure` at `:458-470` switches on `requestError?.response?.data?.details?.code`. **Shape verified end to end** — see "Error-shape trace" below. The translation is correct; where the translated sentence is *displayed* is not. | **met in logic, defeated in presentation — F2** |
| T3.7 Active/Archived filter | `:583-604`, `:614-617`, `:644-647`. `view` threaded into `loadPatients` at `:411-414`. | **met (static)** |
| T3.8 restore from the Archived view | `:502-516`; the row action flips to Restore under `view === "ARCHIVED"` (`:679,688`). | **met (static)** |
| T3.9 view switch clears selection | `changeView` at `:472-478` sets `selectedPatient` to `null` (and clears `message`/`error`). Belt and braces: `refreshPatients` re-resolves the selection against the new list and nulls it when absent (`:416-420`). No stale record modal is reachable. | **met** |

### Error-shape trace (the item most likely to have been a silent bug — it is not)

`describeArchiveFailure` reads `requestError?.response?.data?.details?.code`
(`:459`). Traced:

1. `server/src/services/patientArchiveService.js:112-124` throws
   `new AppError(message, 409, { code: "PATIENT_ARCHIVE_ACTIVE_VISIT", … })`;
   `:137-146` the same for `PATIENT_ARCHIVE_UNPAID_BILL`.
2. `server/src/common/utils/AppError.js:6` stores the third argument verbatim as
   `this.details`.
3. `server/src/middleware/errorHandler.js:42-48` responds
   `{ message, details: statusCode < 500 ? error.details : undefined }`. 409 is
   under 500, so `details` is serialised.
4. Axios puts the body at `error.response.data`, giving
   `error.response.data.details.code`.

That is the same path `client/src/services/api.js:65` already uses for
`PERSONNEL_MFA_REQUIRED`, so the convention is followed. Nothing in
`useReverifiedAction` eats it: `getReverificationHint` only inspects status 403
(`client/src/hooks/useReverifiedAction.js:17-19`) and rethrows everything else
(`:52`). **No shape mismatch. This one is correct.** The literals also match the
server exactly, and the integration suite asserts the same two strings
(`server/tests/integration/patient-directory-archive-flow.test.js:373,414`).

### Other checks the caller asked for

- **`view` reaches both endpoints.** Client always sends it (`:411-414`).
  `getDoctorPatients` / `getStaffPatients` forward `filters` as query params
  (`doctorModuleService.js:57-62`, `staffService.js:25-30`). Both server schemas
  accept it: `doctorPatientQuerySchema` `view: z.enum(["ACTIVE","ARCHIVED"]).optional()`
  (`server/src/common/validators/doctorModuleSchemas.js:147`) and
  `patientSearchSchema` likewise (`server/src/common/validators/staffSchemas.js:13`).
  Both services read it: `server/src/services/doctorModuleService.js:1827` and
  `server/src/services/staffService.js:242-258`. Controllers pass it through
  (`doctorModuleController.js:164-166`, `staffController.js:64-66`). **Pass.**
- **Hook safety.** `useReverifiedAction` is called twice, unconditionally, at the
  top of the component (`:390-391`), before every `useState`. Hook order is
  therefore identical on all three caller pages. The no-op fallback only changes
  the *identity* of the wrapped function each render, never the number of hooks;
  `runArchive`/`runRestore` appear in no dependency array (`refreshPatients`
  depends only on `[loadPatients, submittedSearch, view]`, `:427`), so there is no
  render loop. All three `loadPatients` props are stable (`useCallback([])` on the
  doctor and secretary pages, a module-level function on the staff page), so the
  existing refresh wiring is undisturbed. The no-op is unreachable: the only
  callers are `confirmArchive` and `restore`, reachable only from the action
  button, which only renders when `canArchive`. **Pass** — with the nit at F4.
- **No client-side guard duplication.** The client never queries appointment
  status or payment state and never filters rows on either. The only client-side
  precondition is the three-character reason length, which the plan explicitly
  asked for as a mirror of the server's `min(3)`. The archived/active split is
  decided entirely server-side. **Pass.**
- **Colour tokens.** A scan of the whole file for raw Tailwind colour families
  (`(bg|text|border|ring|from|to|via|divide|outline|shadow|placeholder|fill|stroke)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+`)
  returns **zero matches**. Every colour in the new markup resolves to a token
  defined in `client/src/styles.css`: `accent-cta` (`:81`), `hairline` (`:178`),
  `ink` / `ink-soft` (`:159-160`), `canvas-soft` / `canvas-muted` (`:176-177`),
  `brand-*` (`:27-37`), `danger-*` (`:127-137`), `hero` (`:164`). `bg-white` /
  `text-white` are used, as they are throughout the repository; `white` is not a
  Tailwind colour *family* and I do not read the rule as forbidding it.
  **Pass.** Attribution note: the staged copy of this file still used
  `bg-slate-100`, `text-slate-600`, `hover:bg-slate-50` etc. in `PatientMeta` and
  `PatientNameItem`. The token migration therefore happened in the same
  uncommitted window as plan 3 and I **cannot prove** whether plan 3 or the
  concurrent restyle performed it. The end state is clean either way, which is
  what the acceptance item requires.
- **Status badge glyph rule.** Nothing in the new markup is a `StatusBadge`, and
  no new state is signalled by colour alone — the archived state is plain text
  (`:336-340`) and the filter's selected state carries `aria-pressed` (`:591`) in
  addition to its fill. `project.md`'s single-source rule for `statusTone.js` /
  `StatusBadge.jsx` is not contradicted. **Pass**, with F6 as an optional nit.
- **Modals at page root.** The archive dialog uses the existing `FormDialog`,
  which `createPortal`s to `document.body`
  (`client/src/components/common/FormDialog.jsx:76,117`) and traps focus
  (`:48-74`), exactly as the plan directed. **Pass.**

### Findings

| # | Severity | Finding | Where | Required fix |
| --- | --- | --- | --- | --- |
| F1 | **major** | `PatientDirectoryPage.jsx` is **761 lines** against `project.md`'s *hard limit* of 500 (`.agents/rules/project.md:128`). Plan 3's own Acceptance section required the archived row to be extracted into its own component rather than letting the file grow; the extraction was not done. The implementer flagged this himself (`impl-3-directory-controls.md:107-113`), which is to his credit, but flagging a breach does not discharge it. **Attribution:** the staged copy of the same uncommitted file was already 543 lines, so plan 3 worsened a breach that already existed rather than creating it (+218 lines), and 14 other client files already exceed 500 — `PaymentWorkspacePage.jsx` at 2635. That context argues against calling it a blocker; it does not make a named, unmet plan acceptance item a minor. | `client/src/pages/common/PatientDirectoryPage.jsx:1-761` | Extract until the file is under 500. The natural cut is the record-modal presentation block — `DetailRow`, `RecordSection`, `LatestVisitRow`, `LatestVisitSummary`, `VisitHistory`, `PatientRecordModal` (`:42-284`, ~243 lines) — into `client/src/pages/common/PatientRecordModal.jsx`, which also satisfies the plan's intent at lower risk than re-cutting the row a second time. Alternatively extract `PatientNameItem` plus its archived detail line and action button (`:286-374`) as the plan literally worded it. Do not simply re-wrap lines. |
| F2 | **major** | **An archive failure is reported where the open dialog covers it.** On failure `confirmArchive` deliberately leaves `archiveTarget` set so the dialog stays open (`:495-497`) and writes the message to page-level `error` (`:496`), rendered at `:640` with `.status-error` — which `client/src/styles.css:334-338` defines as `fixed right-4 top-24 **z-50**` with `animation: toast-dismiss 5.5s forwards`. `FormDialog`'s overlay is `fixed inset-0 **z-[85]** bg-hero/55` (`client/src/components/common/FormDialog.jsx:84`). The toast therefore paints *under* a full-viewport 55 % scrim, in the opposite corner from the dialog the user is looking at, and `toast-dismiss` ends at `visibility: hidden` (`client/src/styles.css:300-304`), so it is gone after 5.5 s. Worse, a second identical failure sets the same string, React does not remount the node, and the CSS animation does not restart — the user sees **nothing at all** on the retry. This defeats T3.6 outright: the two conflict sentences the client was built to translate, and the "Verification was cancelled" message for AC11, are effectively unreadable. `FormDialog`'s own docstring states the opposite contract — "a failed save should leave the dialog open with the error still visible" (`FormDialog.jsx:12`). This is exactly the class of defect the implementer could not catch without a signed-in session, and the plan's own Verification step ("read both messages") cannot pass as built. | `client/src/pages/common/PatientDirectoryPage.jsx:480-500` (setter), `:640` (render site), `client/src/components/common/FormDialog.jsx:84` (overlay `z-[85]`), `client/src/styles.css:334-338` (toast `z-50`) | Surface the archive failure **inside** the dialog: hold it in a separate state (e.g. `archiveError`) and render it in the dialog body beside the Reason field, where `FormDialog`'s portal puts it above its own overlay. Keep the page toast for the restore path if wanted (no dialog is open there, so it is visible). Do not raise the toast's `z-index` above the dialog — `DashboardLayout.jsx:437` already uses `z-[80]` for its own modal, so toasts-below-dialogs is the established convention and changing it would move the bug elsewhere. |
| F3 | minor | The archived row formats the date with `new Date(archive.archivedAt).toLocaleDateString()` while `formatLongDate` is imported at `:10` and used for every other date in the same file (`:146`, `:236`, `:255`). AC3's "date" is satisfied either way, but the archived row will read in a different style from the record modal directly beneath it. | `client/src/pages/common/PatientDirectoryPage.jsx:338` | Use `formatLongDate(archive.archivedAt)`. |
| F4 | minor | The no-op reverification fallback resolves successfully. It is unreachable today (verified above), but if a later edit ever let the control render without callbacks, `await runArchive(...)` would resolve and `:493` would announce "`<name>` was archived." when nothing happened — a false success report on a patient-visibility action. | `client/src/pages/common/PatientDirectoryPage.jsx:390-391` | Make the fallback throw, e.g. `async () => { throw new Error("Archiving is not available for this role."); }`, so an unreachable path stays loud if it ever becomes reachable. |
| F5 | minor | Flow content inside a `<button>`: the record button contains `<div>` and `<p>` elements, including the new archived detail line. `<button>`'s HTML content model is phrasing content, so this is invalid markup. The caller's "no nested buttons" requirement is satisfied — this is a different, lesser validity issue, it is **pre-existing** (the old single-`<button>` row had the same `<div>`/`<p>` children), and browsers tolerate it. Plan 3 carried it forward and added one more `<p>`. | `client/src/pages/common/PatientDirectoryPage.jsx:314-370`, new line at `:335-341` | Optional, or a follow-up: use `<span class="block">` in place of the inner `<div>`/`<p>`. Not worth a second structural pass on its own. |
| F6 | minor | Under the Archived view an archived row is distinguished only by a free-text sentence; the row's meta pill at `:352` still shows the *appointment* status, and nothing marks the row itself as archived for someone who skims. No `project.md` rule is broken (no colour-only signal is used), but the directory's own conventions would suggest a glyph or pill. | `client/src/pages/common/PatientDirectoryPage.jsx:335-341`, `:345-353` | Optional. If taken, use the existing `StatusBadge` / `statusTone.js` rather than a one-off pill, per `project.md`. |
| F7 | minor / scope | The implementation report states `DoctorPatientsPage.jsx` is "**Deliberately unchanged**" (`impl-3-directory-controls.md:32`). The working tree shows a one-line addition to it: `headerClassName="doctor-hero-card"` (`:13`). **Attribution:** the identical `*-hero-card` addition appears in the secretary and staff pages in the same diff and matches the restyle running across ~60 client files, so I attribute it to the concurrent restyle and not to plan 3 — but with no committed baseline I **cannot prove** authorship either way. The behavioural claim that matters (no archive/restore callbacks are passed, so the control cannot render) is unaffected and holds. The report's wording is nonetheless inaccurate. | `client/src/pages/doctor/DoctorPatientsPage.jsx:13`; `impl-3-directory-controls.md:32` | Correct the report to say the file received no plan-3 change but does carry one cosmetic line from the concurrent restyle, or confirm which change set owns that line. |
| F8 | minor / outside this plan | Reported, not fixed, per `AGENTS.md`: (a) `StaffPatientsPage.jsx:12` passes `layout="rows"`, a prop `PatientDirectoryPage` does not accept and never has — dead, and it is an unchanged context line, so pre-existing. (b) Malformed Tailwind classes `p-4-[2px]` in `FormDialog.jsx:84` and `p-3-[2px]` in `DashboardLayout.jsx:437`. (c) `review-1-*.md` is absent from the feature folder although plan 3 records plan 1 as "independently reviewed and passed" — the evidence for that claim is not in the folder. | as listed | Out of scope for this review round. Raise separately. |

Severity key: blocker = breaks a decision, security or data; major = acceptance
not met or wrong behavior; minor = style or small risk (does not block `pass`).

### Spec decisions

Nothing in this diff contradicts D1–D12 or
`.agents/decisions/0001-payment-release-reverification-exceptions.md`.
Specifically: D3 and D4 are implemented client-side as written (filter on all
three directories, restore from the same screen); D6 is implemented exactly as
the spec words it — view-only for the doctor, filter present, record openable,
no control rendered. No new reverification exception is introduced; both actions
go through `useReverifiedAction`, consistent with D7. The client adds no
visibility rule of its own, so D1's "one archived state per patient" stays a
server fact.

### Scope check

- Changes outside the plan: **none attributable to plan 3.** The six touched
  files are exactly the six the plan names. The `headerClassName` additions in
  all three caller pages (F7) belong to the concurrent restyle on the balance of
  evidence; I cannot prove it without a baseline.
- No test framework was added, as the plan forbade. `client/package.json` gains
  no dependency in this diff.
- No server file, schema, migration, spec or plan was modified.

### Tests

Plan 3 correctly adds no client tests: there is no client unit-test runner, the
plan forbade adding one, and adding a dependency is an "ask first" item in
`project.md`. **I judge that acceptable for AC6 and not acceptable as a resting
place for AC3.** AC6 is *statically* provable — "the control is absent from the
DOM" reduces to "exactly three call sites exist and one passes no callbacks",
which a reader can verify in under a minute and I did. AC3 is a rendering claim
about data crossing a network boundary, and F2 is proof that this plan's
presentation layer can be wrong in a way that reading the code almost hides.
The right follow-up is not a new client test runner but a Playwright spec on the
existing harness (`tests/e2e/`, already in `project.md`'s command list, already
needing Clerk keys), covering: directory loads, Archived filter selected,
archived row shows reason/actor/date, and the doctor's row has no second button.
That is a separate plan and should not be bolted onto this fix round.

### Unverified manual and operational checks

I am in the same position as the implementer: the three Patients pages sit behind
protected routes needing a signed-in secretary, OPD staff member or doctor with
strict MFA, and I have no credentials. Per instruction I did not attempt to sign
in, create an account or seed a user. Everything below is **unproven** and needs
a human at a keyboard.

| What must be proven | Who must be signed in | Exactly what to click |
| --- | --- | --- |
| AC3 (reason, actor, date on an archived row) | secretary, then OPD staff, then doctor — all three, because one component serves three modes | Open Patients. Click **Archive** on any row, type a reason, click **Archive patient**. Click the **Archived** filter pill. Confirm the row shows "Archived by `<your name>` on `<date>` — `<your reason>`". Repeat on all three pages; on the doctor page reach the Archived view by the filter alone. |
| AC6 (no archive/restore control for a doctor) | doctor | Open Patients. In **Active** and again in **Archived**, Tab through one row: there must be exactly **one** tab stop per row, and DevTools → inspect the row must show a single `<button>` with no sibling button. Click the row and confirm the record modal opens on an archived patient. |
| T3.1 (keyboard reachability, secretary/staff) | secretary or OPD staff | Tab into a row: **two** tab stops, the record button then the Archive/Restore button, each with a visible focus ring. Space/Enter on the first opens the record; on the second opens the dialog or restores. |
| T3.4 (required reason) | secretary or OPD staff | Open the Archive dialog. **Archive patient** must be disabled while the box is empty or under three characters, and enable on the third. |
| T3.5 / AC11 (reverification) | secretary or OPD staff, ten minutes after last verifying | Click **Archive patient**. The Clerk challenge must appear **before** anything changes. Cancel it: the patient must still be in the Active list after a Refresh. **Note F2 — the cancellation message is currently rendered behind the still-open dialog, so expect to see nothing; that is the bug, not a passing test.** |
| T3.6 (both conflict messages) | OPD staff | Check a patient in so they are `CHECKED_IN`/`IN_QUEUE`/`IN_CONSULTATION` today, then try to archive them. Then find a patient with a posted `UNPAID` payment record and try to archive them. **This is the check that will expose F2:** the dialog will stay open and the explanation will be dimmed behind the scrim in the top-right corner, disappearing after about five seconds. Verify F2 before and after the fix. |
| T3.8 / AC4 (restore) | secretary or OPD staff | In **Archived**, click **Restore**. The patient must leave the Archived list and reappear under **Active**. |
| T3.9 (no stale modal) | any of the three | In **Active**, click a row to open the record. Close it. Click a row again, and while the modal is open click the **Archived** pill. No modal may remain, and no modal may show a patient absent from the new list. |
| Search combined with the Archived view | OPD staff | Type a name, Search, then switch to **Archived**. Confirm the search still applies and the results are archived patients only. Server behaviour, plan 1's to own, but the client sends both parameters together and nobody has watched it. |

### Verdict and next step

**changes-requested.** Two major findings: F1 (the 500-line hard limit and the
plan's own extraction requirement) and F2 (archive failure messages rendered
beneath the open dialog, which defeats T3.6 and the AC11 feedback path). Lint
and build both pass cleanly. The part of this plan I was asked to doubt most —
the `details.code` shape — is correct end to end, and AC6 is genuinely met by
construction.

Next step: `/sdd-implement` for a fix round covering F1 and F2, and the one-line
report correction at F7. F3 and F4 are cheap and worth taking in the same pass.
F5, F6 and F8 do not block.

<!-- Add "## Round 2", "## Round 3" below for later rounds. -->
