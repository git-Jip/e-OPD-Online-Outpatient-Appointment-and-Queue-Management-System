import { DoctorAppointmentsPage } from "../doctor/DoctorAppointmentsPage.jsx";
import { getLocalDateText } from "../../utils/date.js";

export function SecretaryAppointmentsPage() {
  return (
    <DoctorAppointmentsPage
      headerEyebrow="Doctor secretary"
      headerTitle="Appointment requests"
      headerDescription="Approve or reject patient appointment requests, then monitor today's approved appointments and history."
      headerClassName="secretary-hero-card"
      headerVariant="compact"
      defaultDate={getLocalDateText()}
      showSecretaryViews
    />
  );
}
