import { PersonnelProfilePage } from "../common/PersonnelProfilePage.jsx";
import {
  getDoctorModuleProfile,
  updateDoctorModuleProfile,
} from "../../services/doctorModuleService.js";

export function SecretaryProfilePage() {
  return (
    <PersonnelProfilePage
      headerClassName="secretary-hero-card"
      roleLabel="Secretary"
      loadProfile={getDoctorModuleProfile}
      saveProfile={updateDoctorModuleProfile}
    />
  );
}
