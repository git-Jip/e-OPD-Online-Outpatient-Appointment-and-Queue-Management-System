import { PersonnelProfilePage } from "../common/PersonnelProfilePage.jsx";
import { DoctorPictureEditor } from "../../components/doctor/DoctorPictureEditor.jsx";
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
    >
      <DoctorPictureEditor />
    </PersonnelProfilePage>
  );
}
