import { WalkInRegistrationPage } from "../common/WalkInRegistrationPage.jsx";
import {
  getStaffDoctors,
  registerWalkIn,
  searchStaffPatients,
} from "../../services/staffService.js";

export function StaffWalkInPage() {
  return (
    <WalkInRegistrationPage
      headerClassName="staff-hero-card"
      registerWalkInVisit={registerWalkIn}
      searchPatients={searchStaffPatients}
      loadDoctors={getStaffDoctors}
      queueLinkTo="/staff/appointments"
      allowPatientInvitation
      allowPatientConnection
    />
  );
}
