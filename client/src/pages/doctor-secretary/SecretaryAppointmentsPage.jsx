import { DoctorAppointmentsPage } from "../doctor/DoctorAppointmentsPage.jsx";
import { getLocalDateText } from "../../utils/date.js";

export function SecretaryAppointmentsPage() {
  return (
    <DoctorAppointmentsPage
      headerEyebrow="Secretary"
      headerTitle="Appointments"
      headerDescription="Review requests, manage today's booked visits, and find past appointments."
      headerClassName="secretary-hero-card"
      headerVariant="compact"
      defaultDate={getLocalDateText()}
      showSecretaryViews
    />
  );
}
