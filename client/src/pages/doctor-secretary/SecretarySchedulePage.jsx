import { DoctorSchedulePage } from "../doctor/DoctorSchedulePage.jsx";

export function SecretarySchedulePage() {
  return (
    <DoctorSchedulePage
      headerEyebrow="Doctor secretary"
      headerTitle="Clinic schedule control"
      headerDescription="Maintain the assigned doctor's clinic hours and appointment cancellations."
      headerClassName="secretary-hero-card"
      headerVariant="compact"
    />
  );
}
