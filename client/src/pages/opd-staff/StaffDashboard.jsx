import { DashboardWelcome } from "../../components/common/DashboardWelcome.jsx";

export function StaffDashboard() {
  return (
    <DashboardWelcome
      title="OPD staff dashboard"
      description="Manage walk-ins, appointments, queues, priorities, payments, and operational reports."
      summaryItems={[
        {
          label: "Front desk",
          value: "Walk-ins",
          description: "Register patients and issue queue numbers quickly.",
        },
        {
          label: "Queue flow",
          value: "Active",
          description: "Call, serve, complete, and skip entries from one queue view.",
        },
        {
          label: "Verification",
          value: "Priority",
          description: "Review priority and payment records before approval.",
        },
        {
          label: "Operations",
          value: "Reports",
          description: "Export the clinic data needed for daily review.",
        },
      ]}
      items={[
        { title: "Register walk-ins", href: "/staff/walk-ins", description: "Find or register patients and issue queue numbers." },
        { title: "Process appointments", href: "/staff/appointments", description: "Confirm, check in, cancel, and queue appointments." },
        { title: "Manage queue", href: "/staff/queue", description: "Call, serve, complete, and skip queue entries." },
        { title: "Verify priority", href: "/staff/priorities", description: "Review priority claims before approving them." },
        { title: "Verify payments", href: "/staff/payments", description: "Record and manually verify OPD payments." },
        { title: "Generate reports", href: "/staff/reports", description: "Export appointment, queue, payment, and schedule data." },
      ]}
    />
  );
}
