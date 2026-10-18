import { DoctorAppointmentsPage } from "../doctor/DoctorAppointmentsPage.jsx";
import { getLocalDateText } from "../../utils/date.js";

export function SecretaryAppointmentsPage() {
  return (
    <DoctorAppointmentsPage
      headerEyebrow="Secretary"
      headerTitle="Appointments"
      headerDescription="Manage today's appointments, review new requests, and see visit history."
      headerClassName="secretary-hero-card"
      headerVariant="compact"
      defaultDate={getLocalDateText()}
      showSecretaryViews
    />
  );
}
