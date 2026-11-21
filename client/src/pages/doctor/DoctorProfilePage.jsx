import { PersonnelProfilePage } from "../common/PersonnelProfilePage.jsx";
import { DoctorIdentityBand } from "../../components/doctor/DoctorIdentityBand.jsx";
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
      renderBand={(profile) => <DoctorIdentityBand profile={profile} />}
    />
  );
}
