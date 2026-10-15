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
