# Patient attendance policy rollback

Restore the previous application version while keeping these additive tables and their records. Earlier versions continue to read appointment and queue statuses, but do not enforce the new booking restriction or record new strikes. Any existing restriction can be audited from the preserved records. Re-enabling the feature restores enforcement for restrictions that have not expired or been lifted.

No old no-show records are backfilled. A separately reviewed migration may remove the new tables after resolving attendance review and retention needs.
