import { PersonnelProfilePage } from "../common/PersonnelProfilePage.jsx";
import {
  getDoctorModuleProfile,
  updateDoctorModuleProfile,
} from "../../services/doctorModuleService.js";

export function SecretaryProfilePage() {
  return (
    <PersonnelProfilePage
      roleLabel="Secretary"
      loadProfile={getDoctorModuleProfile}
      saveProfile={updateDoctorModuleProfile}
    />
  );
}
