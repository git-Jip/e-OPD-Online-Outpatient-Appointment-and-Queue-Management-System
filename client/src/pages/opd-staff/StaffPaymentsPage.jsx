import { PaymentWorkspacePage } from "../common/PaymentWorkspacePage.jsx";
import { getStaffPayments } from "../../services/staffService.js";

/* Module scope for the same reason as SecretaryPaymentsPage: an inline array
   literal changes identity every render and restarts loadData. */
const worklistPaymentStatuses = ["PENDING_VERIFICATION"];

export function StaffPaymentsPage() {
  return (
    <PaymentWorkspacePage
      headerClassName="staff-hero-card"
      getPaymentRecords={getStaffPayments}
      canVerifyPayments={false}
      worklistPaymentStatuses={worklistPaymentStatuses}
      canRecordPayments={false}
      filterPaymentsByDate={false}
      autoRefreshMs={10000}
      showHeaderControls={false}
      headerEyebrow="OPD staff billing"
      headerTitle="Payment records"
      headerDescription="Monitor exceptional payments awaiting secretary review and view verified payment history."
    />
  );
}
