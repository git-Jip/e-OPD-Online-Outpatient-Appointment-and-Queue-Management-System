import { PersonnelProfilePage } from "../common/PersonnelProfilePage.jsx";
import {
  getDoctorModuleProfile,
  updateDoctorModuleProfile,
} from "../../services/doctorModuleService.js";

export function DoctorProfilePage() {
  return (
    <PersonnelProfilePage
      roleLabel="Doctor"
      loadProfile={getDoctorModuleProfile}
      saveProfile={updateDoctorModuleProfile}
    />
  );
}
