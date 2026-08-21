import { DashboardWelcome } from "../../components/common/DashboardWelcome.jsx";

export function DoctorDashboard() {
  return (
    <DashboardWelcome
      title="Doctor dashboard"
      description="Manage clinic availability and monitor your outpatient appointments."
      summaryItems={[
        {
          label: "Clinic setup",
          value: "Schedules",
          description: "Keep weekly clinic hours and exceptions current.",
        },
        {
          label: "Patient flow",
          value: "Appointments",
          description: "Review bookings, queue status, and cancellation activity.",
        },
        {
          label: "Availability",
          value: "Live",
          description: "Patient calendars use your active schedule in real time.",
        },
      ]}
      items={[
        {
          title: "Manage schedules",
          href: "/doctor/schedules",
          description: "Set weekly clinic hours and cancel appointments when needed.",
        },
        {
          title: "Monitor appointments",
          href: "/doctor/appointments",
          description: "Review patient bookings, queue status, and cancellations.",
        },
      ]}
    />
  );
}
