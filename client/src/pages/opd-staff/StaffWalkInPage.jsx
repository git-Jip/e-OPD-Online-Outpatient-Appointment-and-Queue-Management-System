import { WalkInRegistrationPage } from "../common/WalkInRegistrationPage.jsx";
import {
  getStaffDoctors,
  registerWalkIn,
  searchStaffPatients,
} from "../../services/staffService.js";

export function StaffWalkInPage() {
  return (
    <WalkInRegistrationPage
      registerWalkInVisit={registerWalkIn}
      searchPatients={searchStaffPatients}
      loadDoctors={getStaffDoctors}
      queueLinkTo="/staff/appointments"
    />
  );
}
