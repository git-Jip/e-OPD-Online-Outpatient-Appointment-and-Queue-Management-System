import { PersonnelProfilePage } from "../common/PersonnelProfilePage.jsx";
import {
  getStaffProfile,
  updateStaffProfile,
} from "../../services/staffService.js";

export function StaffProfilePage() {
  return (
    <PersonnelProfilePage
      headerClassName="staff-hero-card"
      roleLabel="OPD staff"
      loadProfile={getStaffProfile}
      saveProfile={updateStaffProfile}
    />
  );
}
