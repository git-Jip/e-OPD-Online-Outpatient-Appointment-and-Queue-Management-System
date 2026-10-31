-- Expand only: existing generated reports remain active and their files are preserved.
ALTER TABLE "ReportExport" ADD COLUMN "archivedAt" TIMESTAMP(3);

CREATE INDEX "ReportExport_generatedById_archivedAt_createdAt_idx"
  ON "ReportExport"("generatedById", "archivedAt", "createdAt");

-- Rollback, if required: drop the index above, then only the archivedAt column.
