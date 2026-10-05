import { DashboardWelcome } from "../../components/common/DashboardWelcome.jsx";

export function AdminDashboard() {
  return (
    <DashboardWelcome
      headerClassName="admin-hero-card"
      title="Administrator dashboard"
      description="Manage e-OPD accounts, role access, audit records, backups, and archived accounts."
      summaryItems={[
        {
          label: "Accounts",
          value: "Roles",
          description: "Grant access for patients, doctors, secretaries, staff, and admins.",
        },
        {
          label: "Permissions",
          value: "Control",
          description: "Tune module access without changing the app code.",
        },
        {
          label: "Pricing",
          value: "Rules",
          description: "Maintain the service rates used by billing workspaces.",
        },
        {
          label: "Traceability",
          value: "Audit",
          description: "Review system actions and role-sensitive changes.",
        },
      ]}
      items={[
        {
          title: "Manage users",
          href: "/admin/users",
          description:
            "Create doctor, OPD staff, and administrator accounts and control account status.",
        },
        {
          title: "Access privileges",
          href: "/admin/privileges",
          description: "Configure module access for each system role.",
        },
        {
          title: "Price rules",
          href: "/admin/price-rules",
          description:
            "Create and update the standard OPD service rates used during billing.",
        },
        {
          title: "Audit trail",
          href: "/admin/audit-trail",
          description: "Review traceable system actions and record changes.",
        },
        {
          title: "Backups",
          href: "/admin/backups",
          description: "Create and download protected application-data snapshots.",
        },
        {
          title: "Archives",
          href: "/admin/archives",
          description:
            "Review and restore archived accounts and patient records.",
        },
      ]}
    />
  );
}
