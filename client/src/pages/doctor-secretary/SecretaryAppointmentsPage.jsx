import { DoctorAppointmentsPage } from "../doctor/DoctorAppointmentsPage.jsx";
import { getLocalDateText } from "../../utils/date.js";

export function SecretaryAppointmentsPage() {
  return (
    <DoctorAppointmentsPage
      headerEyebrow="Secretary"
      headerTitle="Appointments"
      headerDescription="Manage booked visits, cancel appointments when needed, and find past appointments."
      headerClassName="secretary-hero-card"
      headerVariant="compact"
      defaultDate={getLocalDateText()}
      showSecretaryViews
    />
  );
}
