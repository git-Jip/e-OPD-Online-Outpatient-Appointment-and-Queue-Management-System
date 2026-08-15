import { DoctorAppointmentsPage } from "../doctor/DoctorAppointmentsPage.jsx";

export function SecretaryAppointmentsPage() {
  return (
    <DoctorAppointmentsPage
      headerEyebrow="Doctor secretary"
      headerTitle="Appointment coordination"
      headerDescription="Monitor the assigned doctor's patient bookings, queue status, and visit updates."
      headerClassName="secretary-hero-card"
    />
  );
}
