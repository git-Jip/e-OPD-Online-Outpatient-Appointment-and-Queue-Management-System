# Handoff prompts: assisted patient account setup, spec revision 6

Spec and design revision 6 preserve the completed Plan 1-6 work and change only additional Clerk prompts on account-connection actions. Plan 1 is historical, independently reviewed and committed as 8b947ba; Plan 2 is independently reviewed and committed; Plans 3-6 have independent review evidence but remain uncommitted. Plan 7 revision 2 is stale. Revision 3 first removes the extra staff and patient code-redemption prompts, then repeats the live replacement checks before retiring Record links. The user approved revision 3 on 2026-10-08.

Work in C:\Users\JeffPogi\.codex\worktrees\clean-eopd-changes\e-OPD on walkinPatientAccountCreation. The Desktop\e-OPD checkout is a separate older checkout. Preserve unrelated patient-question files and the other row in .agents/state/tasks.md. The patient-question plans overlap shared files and should be revalidated after this feature. Use only a confirmed disposable local database for migrations and mutating tests. No commit, push, non-local database, new live invitation or deployment follows from these prompts.

Run the project doctor before each implementation if available:

~~~powershell
pwsh -NoProfile -File scripts/sdd-doctor.ps1 -Path .
~~~

Record any failure as a failure; do not infer that the doctor, test chain or live Clerk check passed. Before any future commit, run the skill mirror check:

~~~powershell
pwsh -NoProfile -File scripts/sync-skills.ps1 -CheckOnly
~~~

Each plan requires its own user approval against spec revision 5. Implement only that approved plan, write its factual implementation report, use an independent reviewer and report completion to the user. Stop before the next plan until the user says to proceed. Commit only on a separate explicit user request after review. Plan 3 also requires explicit schema/migration approval.

## Plan 2: invitation without checkbox

Request approval of plan-2-walk-in-invitation-ui.md revision 5. After approval:

~~~text
/sdd-implement .agents/features/20261002-assisted-patient-account-setup/plan-2-walk-in-invitation-ui.md
~~~

Then in an independent reviewer session:

~~~text
/sdd-review .agents/features/20261002-assisted-patient-account-setup/plan-2-walk-in-invitation-ui.md
~~~

Report the real Clerk signup/consent result. Stop and tell the user Plan 2 status before Plan 3.

## Plan 3: registration-scoped issuance

After Plan 2 review, request approval of plan-3-counter-pairing-server.md revision 2, explicitly including its additive PatientAccountPairing migration. After approval:

~~~text
/sdd-implement .agents/features/20261002-assisted-patient-account-setup/plan-3-counter-pairing-server.md
~~~

Then independent review:

~~~text
/sdd-review .agents/features/20261002-assisted-patient-account-setup/plan-3-counter-pairing-server.md
~~~

Report migration and strict staff MFA evidence. Stop before Plan 4.

## Plan 4: automatic new-record transfer; older ID check

After Plan 3 review, request approval of plan-4-counter-connection-server.md revision 2. After approval:

~~~text
/sdd-implement .agents/features/20261002-assisted-patient-account-setup/plan-4-counter-connection-server.md
~~~

Then independent review:

~~~text
/sdd-review .agents/features/20261002-assisted-patient-account-setup/plan-4-counter-connection-server.md
~~~

Report transaction, conflict and old-route proof results. Stop before Plan 5.

## Plan 5: patient entry and profile choices

After Plan 4 review, request approval of plan-5-counter-connection-patient-ui.md revision 3. After approval:

~~~text
/sdd-implement .agents/features/20261002-assisted-patient-account-setup/plan-5-counter-connection-patient-ui.md
~~~

Then independent review:

~~~text
/sdd-review .agents/features/20261002-assisted-patient-account-setup/plan-5-counter-connection-patient-ui.md
~~~

Report signed-in patient results. Stop before Plan 6.

## Plan 6: staff success handoff and affected Patients view

After Plan 5 review, request approval of plan-6-counter-connection-staff-ui.md revision 2. After approval:

~~~text
/sdd-implement .agents/features/20261002-assisted-patient-account-setup/plan-6-counter-connection-staff-ui.md
~~~

Then independent review:

~~~text
/sdd-review .agents/features/20261002-assisted-patient-account-setup/plan-6-counter-connection-staff-ui.md
~~~

Report new/older staff and queue results. Stop before Plan 7.

## Plan 7: remove extra prompts, verify replacement, then retire Record links

The user approved `plan-7-retire-record-links.md` revision 3 on 2026-10-08. First remove only the additional Clerk prompts for authorized OPD staff account-connection actions and eligible patient counter-code redemption at both API and UI boundaries. Keep sign-in authenticator, the counter code, separate permission and older-record ID/account checks. Independently review that focused slice, then run the real live Clerk and affected Patients checks. Retire the separate Record links module only after those checks pass. After approval:

~~~text
/sdd-implement .agents/features/20261002-assisted-patient-account-setup/plan-7-retire-record-links.md
~~~

Then independent review:

~~~text
/sdd-review .agents/features/20261002-assisted-patient-account-setup/plan-7-retire-record-links.md
~~~

Report historical-row preservation, old URL/POST behavior and full gate results. Ask separately before any commit or push.
