import { PageHeader } from "../../components/common/PageHeader.jsx";
import { HospitalBackupPanel } from "../../components/backup/HospitalBackupPanel.jsx";

export function AdminBackupPage() {
  return (
    <section className="min-w-0">
      <PageHeader
        icon="download"
        eyebrow="Administration"
        title="Backups"
        description="Create encrypted hospital snapshots and review verified copies and recovery tests."
      />
      <HospitalBackupPanel />
    </section>
  );
}
