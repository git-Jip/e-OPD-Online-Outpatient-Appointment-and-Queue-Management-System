import { DoctorAppointmentsPage } from "../doctor/DoctorAppointmentsPage.jsx";

export function SecretaryAppointmentsPage() {
  return (
    <DoctorAppointmentsPage
      headerEyebrow="Secretary"
      headerTitle="Appointments"
      headerDescription="Manage booked visits, cancel appointments when needed, and find past appointments."
      showSecretaryViews
    />
  );
}
