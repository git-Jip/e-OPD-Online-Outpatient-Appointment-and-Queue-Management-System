import { PatientDirectoryPage } from "../common/PatientDirectoryPage.jsx";
import { getDoctorPatients } from "../../services/doctorModuleService.js";

export function SecretaryPatientsPage() {
  return (
    <PatientDirectoryPage
      title="Doctor's patients"
      subtitle="Only patients connected to your assigned doctor's OPD appointments are shown here."
      mode="secretary"
      loadPatients={getDoctorPatients}
    />
  );
}
