# Branch UI and protected-screen verification — 2026-10-10

## Target and limits

- Checkout: `remaining-desktop-changes` worktree, starting at `c3b657b` (`feat: refine remaining patient and staff UI`), with local polish changes still uncommitted.
- Browser: branch client at `http://127.0.0.1:5174`, connected to the local development API at port 4000. The earlier browser run against port 5173 exercised the different primary checkout and is excluded from the branch results below.
- The user entered disposable role-account credentials and MFA codes in the app. No credentials were entered in chat or saved in this report.
- One seeded demo patient was archived and restored through the Secretary and Administrator screens, then archived and restored through OPD Staff. A further Secretary archive and restore exercised Clerk challenges. The record is active again. No payment exception was closed and no checkout payment was submitted.

## Existing commit review

An independent reviewer inspected all 12 files in `c3b657b` against the real diff. The commit removed visible `e-OPD` labels from the sign-in header and dashboard sidebar despite approved landing spec D10 and Plan 7 explicitly retaining them. This was corrected locally in `AuthLayout.jsx` and `DashboardLayout.jsx`; the approved spec was not changed. The reviewer also found the new 25-item Secretary checkout review dialog scrolled its entire overlay, leaving its heading and page controls out of view. A bounded, internally scrollable body and fixed pager were added locally through opt-in `FormDialog` props. The same independent reviewer rechecked all three local corrections and passed them; the payment follow-up verdict is in `../features/20261003-payment-checkout-integrity/review-4-secretary-reconciliation.md`.

## Protected browser evidence

| Role/screen | Observed on the branch app | Remaining limit |
| --- | --- | --- |
| Patient scheduler | Signed in; doctor directory and field filter loaded. A doctor profile and appointment calendar opened. An available date exposed selectable half-hour times; choosing a time enabled confirmation and revealed the reason form. Switching dates cleared the chosen time and form. No appointment was submitted. | No known occupied-time or partial-absence fixture was available, so those two rendering cases remain unverified. |
| Patient payments | Current and history views loaded; a historical receipt opened with transaction details. | No unpaid test bill was available for a live PayMongo test checkout or return. |
| Doctor Secretary payments | Six pending checkout exceptions loaded with amount, references, reason, and timestamp. The Review dialog opened; Mark reviewed stayed disabled without a note. Keyboard focus wrapped within the dialog. After the layout fix, scrolling moved the list while the heading and page controls stayed visible. At 320x720 the 688px dialog fit the viewport, its body scrolled internally, and the root had no horizontal overflow. | No money-handling exception was marked reviewed. |
| Doctor Secretary directory | The seeded demo patient appeared in Active with a chevron and separate Archive action. Record and Archive were two keyboard stops with visible focus; Space opened both. The record modal opened and closed. Switching from Active to Archived while it was open closed the modal and showed no stale record. A short reason kept archive confirmation disabled; a valid reason enabled it. Archiving removed the patient from Active, and Archived showed reason, actor, and a long date. Secretary Restore succeeded and returned the patient to Active. | Checked-in/unpaid-bill refusal messages were not exercised. |
| Administrator archives | The demo patient archive appeared beside user-account archives with coherent patient details and reason. Administrator Restore succeeded, displayed `Archive restored.`, and marked the row restored. The signed-in landing page showed a Dashboard link and Open dashboard action. The desktop dashboard sidebar displayed the hospital logo; after the spec-alignment fix, the Secretary sidebar visibly displayed the required `e-OPD` label too. | A genuine archived user account was not restored because it would expand account access. The true offline PWA screen was not exercised. |
| Doctor directory | Active rows had no Archive or Restore controls in the DOM. Archived filter listed a seeded archived demo patient; the record modal opened and showed completed visit history. Keyboard navigation encountered one row stop. | None for the three doctor-directory checklist items. |
| OPD Staff directory | Unscoped directory loaded. The seeded demo patient was archived and disappeared from Active search, appeared in Archived search with reason/actor/date, then restored and returned to Active search. The record and Archive buttons were separate keyboard stops with visible keyboard focus. | The OPD Staff search/restore used the same demo patient as the Secretary check rather than a separate D fixture. Cross-role disappearance in the Secretary list while archived was not separately rechecked. |
| Protected 320px and 390px layout | On the OPD Staff directory, root scroll width equaled root client width: 305px at a 320px viewport, and 375px at a 390px viewport (the difference is the vertical scrollbar). The selected mobile tab was fully within the viewport. | Physical touch swipe remains untested. |

### Secretary Clerk challenge (partial AC11)

With Clerk outside test mode, Secretary Archive on the seeded demo patient opened `Verification required` before any archive. Cancelling left the patient in Active and absent from Archived. The audit log was not inspected. Retrying with user-entered credentials and MFA completed the archive: the patient disappeared from Active and appeared in Archived with the new reason. Secretary Restore opened its own Clerk challenge; after the user completed it, Archived returned to its previous single demo record and the patient reappeared in Active (three records). These observations cover the Secretary archive and restore routes only. OPD Staff action-time challenges and the second-archive freshness check remain pending.

## Checks run in this task

| Check | Result |
| --- | --- |
| `git show --check c3b657b` | Passed. |
| `npm run lint` | Passed after the local fixes. |
| `npm run build` | Passed after the local fixes; existing warning for a chunk larger than 500 kB. |
| `npm run db:validate` with a local schema-only placeholder URL | Passed; no database connection or mutation. |
| Branch-targeted `npm run test:e2e -- --config=playwright.branch-check.config.js` | 33 passed after the local fixes. The temporary branch-only config and copied ignored client `.env` were removed after the run. |
| Safe server unit suites | `test:sms-unit`, `test:queue-order`, `test:appointment-check-in`, `test:appointment-intervals`, and `test:account-pairing-code` passed. The first check-in attempt lacked required environment variables; a second run with inert local placeholders passed. |
| `git diff --check` | Passed; Git printed only line-ending conversion warnings. |

The full server integration chain was not run against the standing local development database. A command to create and remove a separate disposable local database for that chain was rejected by automatic policy review (`blocked by policy`); no database was created or changed by that attempt. The focused checks above do not replace the full integration chain.

The user confirmed that no existing demo fixtures are known for a checked-in-today patient, a posted unpaid bill under the assigned doctor, or a doctor/date with an occupied slot or partial absence, and asked to leave those cases pending. No new patient, visit, bill, or absence fixtures were created.
