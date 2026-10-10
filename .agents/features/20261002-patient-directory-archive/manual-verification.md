# Manual verification: patient directory archiving

Everything no agent could prove. Work down it and tick as you go; note anything
that differs, however small.

**Why this exists.** The client work in plans 1, 3 and 4 is covered only by lint
and build — this repository has no client test runner, and the protected routes
need a signed-in session no agent had. One bug in this feature (review 3 F2) was
invisible to every automated check and to three green runs. Reading the code
nearly hides it. Clicking does not.

Run against a dev server (`npm run dev`) and a Clerk instance that is **not**
`NODE_ENV=test` — the reverification section depends on that.

---

## 0. Setup

You need four patients under the same doctor:

- [x] **A** — a finished visit (appointment `COMPLETED`), no unpaid bill
- [ ] **B** — checked in today (`CHECKED_IN`, `IN_QUEUE` or `IN_CONSULTATION`)
- [ ] **C** — a posted bill with status `UNPAID`
- [ ] **D** — any second patient with a finished visit

Sign-ins needed: doctor secretary, OPD staff, doctor, administrator. Personnel
accounts need strict MFA.

---

## 1. Doctor secretary — `/secretary/patients`

- [x] **1.1** Patient **A** is listed. The row shows a chevron on the right and
      an **Archive** button. The old "View record" text is gone.
- [x] **1.2** Press `Tab` through one row: **two** separate stops — the record
      button, then **Archive** — each with a visible focus ring. `Enter` or
      `Space` works on each.
      *(If there is only one stop, the row restructure regressed.)*
- [x] **1.3** Click the row (not the button): the record modal opens, and closes
      cleanly.
- [x] **1.4** Click **Archive** on **A**: a dialog opens titled "Archive
      &lt;name&gt;" with a **Reason** field.
- [x] **1.5** Leave the reason empty, or type 1–2 characters: **Archive patient**
      stays disabled. At 3 characters it enables.
- [x] **1.6** Type a reason and confirm. The dialog closes, a message reads
      "&lt;name&gt; was archived.", and **A disappears from the list**.
- [x] **1.7** Click the **Archived** filter. **A** is listed, showing the reason,
      who archived them, and the date (e.g. "October 2, 2026" — a long date, not
      `10/2/2026`).
- [x] **1.8** Click **Restore** on **A**. Message reads "&lt;name&gt; was
      restored.", and **A** returns under **Active**.
- [x] **1.9** Open a record, then switch the filter while the modal is open: the
      modal must close. No stale record from the other view.

### 1.10 — the bug that was invisible. Do not skip.

- [ ] Try to archive **B** (checked in today). Expect a red message **inside the
      dialog**, above the Reason field, reading:
      *"This patient has a visit in progress today. Finish or cancel it first."*
      The dialog stays open. **B** is not archived.
- [ ] Click **Archive patient** again without changing anything. **The same
      message must still be visible.**
      *(Before the fix it rendered as a toast under the dialog's dim overlay in
      the opposite corner, faded after ~5 s, and on a second attempt showed
      nothing at all.)*
- [ ] Try to archive **C** (posted unpaid bill). Same place, reading:
      *"This patient still has an unpaid bill. Settle or cancel it first."*

---

## 2. OPD staff — `/staff/patients`

The same page, a different (unscoped) list.

- [x] **2.1** **Archive** and **Restore** both present and working, as in §1.
- [ ] **2.2** Archive **D** here, then check `/secretary/patients`: **D** is gone
      there too. Archiving is global — that is spec D1, not a bug.
- [ ] **2.3** With **D** archived, search for their name: they do **not** appear
      in results. Switch to **Archived** and search again: they do.
- [ ] **2.4** Restore **D**.

On 2026-10-10, the OPD Staff search and restore steps passed using **A** again
as the seeded demo record. **D** was not prepared as a separate patient, so
the D-specific checks above remain open. See
`../../state/2026-10-10-protected-ui-verification.md`.

---

## 3. Doctor — `/doctor/patients` (read-only)

- [x] **3.1** Rows have **no Archive button** and no Restore button. Inspect the
      DOM: the control should be **absent**, not present-and-disabled.
- [x] **3.2** The **Archived** filter *is* available, and a doctor can open an
      archived patient's record and see their visit history.
      *(A clinician must not lose sight of history because the front desk tidied
      a list — spec D6.)*
- [x] **3.3** Tab through a row: **one** stop only.

---

## 4. Administrator — `/admin/archives`

This page never showed a patient archive before plan 4.

- [x] **4.1** Archive a patient as a secretary, then open `/admin/archives`.
      The patient archive is **listed** alongside user-account archives.
- [x] **4.2** The row reads sensibly — a patient name and contact number, **not**
      "undefined · undefined".
- [ ] **4.3** Nothing on the page calls a patient archive a "user account": check
      the page heading, the empty state, the button label, and the message after
      restoring.
- [x] **4.4** Click **Restore** on it. It succeeds — **not** "User archive not
      found." The message reads "Archive restored."
- [x] **4.5** Back in `/secretary/patients`, the patient is under **Active**.
- [ ] **4.6** Restore a genuine **user account** archive as well, to confirm that
      path is unchanged.

---

## 5. Return visits

- [ ] **5.1** Archive a patient, then register them as a **walk-in**. They
      reappear in both directories automatically.
- [ ] **5.2** Archive a patient who can sign in, then have them **book an
      appointment** themselves. Same result.
      *(Both are covered by tests, but worth seeing once: a patient standing at
      the counter must never be invisible to the desk.)*

---

## 6. Re-verification (AC11) — the one no test can reach

`requireReverification` is a no-op under `NODE_ENV=test`, so **no automated
check in this repository can tell a route that has it from one that does not.**
This section is the only evidence that exists.

For each of the four routes — secretary archive, secretary restore, staff
archive, staff restore:

- [ ] **6.1** Sign in, then wait out the 10-minute verification window (or sign
      in fresh and go straight to archiving).
- [ ] **6.2** Attempt the action. A Clerk challenge must appear **before**
      anything changes.
- [ ] **6.3** **Cancel** it. Confirm: the patient's state is unchanged, and no
      archive row or audit entry was written.
- [ ] **6.4** Attempt again and satisfy the challenge. The action succeeds.
- [ ] **6.5** Archive a second patient immediately. **No second prompt** inside
      the 10-minute window (spec D7).

Partial branch check on 2026-10-10: the Secretary archive route challenged
before changing demo patient **A**. Cancelling left **A** active and absent from
Archived; the audit log was not inspected. Retrying and satisfying the Clerk
challenge archived **A**. The Secretary restore route then challenged, and
satisfying it restored **A** to Active. OPD Staff challenges, a second archive
within the ten-minute window, and the audit check remain open, so the combined
6.1–6.5 items are not ticked.

---

## 7. Anything odd

- [ ] Any console error in the browser during the above
- [ ] Any message that names the wrong role, patient or action
- [ ] Any status shown by colour alone, with no text or glyph beside it

---

## What a failure here means

| Section | If it fails |
| --- | --- |
| 1.2, 3.3 | The row restructure regressed; the archive control is unreachable by keyboard |
| 1.10 | Review 3 F2 is **not** fixed — the highest-value check on this page |
| 3.1 | AC6 broken: a doctor can reach an action spec D6 denies them |
| 4.1–4.4 | AC13 still unmet, which is what spec revision 2 exists to fix |
| 6.x | AC11 unmet — a sensitive action runs without re-verification |

Record the result against the feature in `.agents/state/tasks.md`, or paste it
back into a session and it will be recorded for you.
