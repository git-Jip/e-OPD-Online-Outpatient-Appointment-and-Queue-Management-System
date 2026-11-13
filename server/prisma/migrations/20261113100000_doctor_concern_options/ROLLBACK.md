# Doctor concern options rollback

Restore the previous application version while retaining this additive table. Existing appointment concern text remains readable, including text generated from selected catalog choices.

The table contains doctor-owned setup data and may be referenced by pending offline actions. Preserve it while either catalog rows or unsynchronized concern changes exist. After those have been resolved and the application no longer uses concern options, a separately reviewed forward migration may drop the table and its indexes.
