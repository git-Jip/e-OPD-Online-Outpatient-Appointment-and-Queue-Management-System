import { DoctorSchedulePage } from "../doctor/DoctorSchedulePage.jsx";

export function SecretarySchedulePage() {
  return (
    <DoctorSchedulePage
      headerEyebrow="Secretary"
      headerTitle="Clinic schedule control"
      headerDescription="Maintain the assigned doctor's clinic hours and appointment cancellations."
    />
  );
}
