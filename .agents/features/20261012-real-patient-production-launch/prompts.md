# Empty-start preflight handoff

Plan 7 supersedes the revision-1 source import and live-cutover preflight tasks for this slice. Plans 1-6 require replanning against spec revision 2 before further implementation.

## After Plan 7 approval

```text
Implement .agents/features/20261012-real-patient-production-launch/plan-7-empty-start-preflight.md against spec revision 2. Build only the read-only code and offline tests. Do not connect to production, import data, deploy, or touch unrelated dirty files. Record actual checks in impl-7-empty-start-preflight.md.
```

## Independent review

```text
Review Plan 7 implementation against the approved plan, spec revision 2, and real diff. Run the focused checks. Record findings in review-7-empty-start-preflight.md. Do not approve your own implementation.
```

## Plan 8: production access seed

After approval, implement `.agents/features/20261012-real-patient-production-launch/plan-8-production-access-seed.md` against spec revision 2. Review the guarded command independently before its hosted `--apply` run. The production target is `khqovdlsgzjyfzmuckyy`; stop if the observed seed is no longer 5/9/13 or any operational table is nonempty. Rerun Plan 7 preflight after the repair.

## Plan 13: hosted application MFA activation gates

After approval, implement `.agents/features/20261012-real-patient-production-launch/plan-13-hosted-mfa-activation.md` against spec revision 5 in the isolated `patient-launch` checkout. Change only local release-gate code and focused tests. Do not apply hosted migrations, set production secrets, deploy, or open traffic. Record actual checks in `impl-13-hosted-mfa-activation.md`, then obtain an independent review in `review-13-hosted-mfa-activation.md` before rollout.

## Plan 14: production MFA schema

After approval, run the single guarded database operation in `plan-14-production-mfa-schema.md` from the paid Render shell. Recheck the exact target and pending list first, apply with the installed Prisma CLI once, and independently verify the two migration rows and four tables. Keep maintenance mode on; stop on any mismatch. Record the command result without credentials or patient data. Do not deploy code or open traffic.

## Plan 15: closed Render Static Site preparation

After approval, implement `plan-15-render-static-preparation.md` against spec revision 6. Add only the closed-by-default static build, Render Static Site definition, focused tests, and design note. Run the stated local checks and record actual results in `impl-15-render-static-preparation.md`. Have a separate reviewer record a verdict in `review-15-render-static-preparation.md`. Do not sync the Blueprint, deploy, change production secrets, or open public traffic.

## Plan 16: closed Render holding rollout

After approval, execute `plan-16-render-static-holding-rollout.md` against spec revision 6. Disable and verify Blueprint Auto Sync before pushing the exact reviewed commit to `patient-launch`; inspect the Blueprint diff, then manually sync only the closed static site. Prove the hosted artifact has no app bundle or registration, and the API remains in Maintenance Mode. Record the actual checks and request independent operational review. Do not activate the React app, attach the hospital domain, or open patient traffic.

## Plan 17: closed custom domain

Execute `plan-17-closed-custom-domain.md` against spec revision 6. Attach `eopd-bbhmc.com` only to the closed Render Static Site, add exactly Render's requested apex and `www` records in Spaceship without altering the five Clerk CNAMEs, and verify HTTPS holding-page equivalence and API Maintenance Mode. Record actual results and request independent review. Do not activate the application or patient traffic.
