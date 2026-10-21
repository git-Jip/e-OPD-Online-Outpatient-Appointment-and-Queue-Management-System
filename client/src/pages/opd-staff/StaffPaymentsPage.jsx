import { PaymentWorkspacePage } from "../common/PaymentWorkspacePage.jsx";
import { getStaffDoctors, getStaffPayments } from "../../services/staffService.js";

/* Module scope for the same reason as SecretaryPaymentsPage: an inline array
   literal changes identity every render and restarts loadData. */
const worklistPaymentStatuses = ["PENDING_VERIFICATION"];

export function StaffPaymentsPage() {
  return (
    <PaymentWorkspacePage
      headerClassName="staff-hero-card"
      getPaymentRecords={getStaffPayments}
      getDoctors={getStaffDoctors}
      canVerifyPayments={false}
      worklistPaymentStatuses={worklistPaymentStatuses}
      canRecordPayments={false}
      filterPaymentsByDate={false}
      autoRefreshMs={10000}
      showHeaderControls={false}
      headerEyebrow="OPD staff · read-only"
      headerTitle="Payment records"
      headerDescription="View verified payment records and items awaiting secretary review. Secretaries collect and verify payments."
    />
  );
}
