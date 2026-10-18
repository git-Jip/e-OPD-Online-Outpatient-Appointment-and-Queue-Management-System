import { DashboardWelcome } from "../../components/common/DashboardWelcome.jsx";

export function DoctorDashboard() {
  return (
    <DashboardWelcome
      headerClassName="doctor-hero-card"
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
          label: "Patient records",
          value: "Completed",
          description: "Review completed consultations and saved diagnoses.",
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
        {
          title: "Monitor patient queue",
          href: "/doctor/queue",
          description: "See who is being served, the next patient, and both queue lanes.",
        },
        {
          title: "Review patient records",
          href: "/doctor/patients",
          description: "Open patients with completed consultations and diagnosis history.",
        },
      ]}
    />
  );
}
