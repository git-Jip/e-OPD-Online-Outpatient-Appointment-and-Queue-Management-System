import { PersonnelProfilePage } from "../common/PersonnelProfilePage.jsx";
import {
  getStaffProfile,
  updateStaffProfile,
} from "../../services/staffService.js";

export function StaffProfilePage() {
  return (
    <PersonnelProfilePage
      roleLabel="OPD staff"
      loadProfile={getStaffProfile}
      saveProfile={updateStaffProfile}
    />
  );
}
