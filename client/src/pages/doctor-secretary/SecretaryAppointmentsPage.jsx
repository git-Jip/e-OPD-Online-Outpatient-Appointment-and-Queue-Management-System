import { DoctorAppointmentsPage } from "../doctor/DoctorAppointmentsPage.jsx";
import { getLocalDateText } from "../../utils/date.js";

export function SecretaryAppointmentsPage() {
  return (
    <DoctorAppointmentsPage
      headerEyebrow="Doctor secretary"
      headerTitle="Appointment coordination"
      headerDescription="Review today's appointments and past appointment records for the assigned doctor."
      headerClassName="secretary-hero-card"
      defaultDate={getLocalDateText()}
      showSecretaryViews
    />
  );
}
