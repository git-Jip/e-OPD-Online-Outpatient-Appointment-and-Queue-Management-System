import { DashboardWelcome } from "../../components/common/DashboardWelcome.jsx";

export function SecretaryDashboard() {
  return (
    <DashboardWelcome
      title="Doctor secretary dashboard"
      description="Coordinate the assigned doctor's clinic schedule and outpatient appointments."
      summaryItems={[
        {
          label: "Clinic calendar",
          value: "Synced",
          description: "Schedule changes affect patient booking availability.",
        },
        {
          label: "Appointments",
          value: "Monitor",
          description: "Track booking status, queues, and patient updates.",
        },
        {
          label: "Doctor support",
          value: "Assigned",
          description: "Work inside the doctor's schedule and appointment flow.",
        },
      ]}
      items={[
        {
          title: "Manage schedules",
          href: "/secretary/schedules",
          description: "Maintain weekly clinic hours and unavailable periods.",
        },
        {
          title: "Monitor appointments",
          href: "/secretary/appointments",
          description: "Review patient bookings, queue status, and cancellations.",
        },
      ]}
    />
  );
}
