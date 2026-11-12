import { PaymentWorkspacePage } from "../common/PaymentWorkspacePage.jsx";
import { getStaffDoctors, getStaffPayments, getStaffPaymentsPage } from "../../services/staffService.js";

/* Module scope for the same reason as SecretaryPaymentsPage: an inline array
   literal changes identity every render and restarts loadData. */
const worklistPaymentStatuses = ["PENDING_VERIFICATION"];

export function StaffPaymentsPage() {
  return (
    <PaymentWorkspacePage
      headerVariant="monitoring"
      getPaymentRecords={getStaffPayments}
      getPaymentPage={getStaffPaymentsPage}
      getDoctors={getStaffDoctors}
      canVerifyPayments={false}
      combinePaymentViews
      showPaymentMethodFilter
      showPaymentDateFilter
      worklistPaymentStatuses={worklistPaymentStatuses}
      canRecordPayments={false}
      filterPaymentsByDate={false}
      autoRefreshMs={10000}
      showHeaderControls={false}
      headerEyebrow="OPD monitoring"
      headerTitle="Payments"
      headerDescription="View payment records across the OPD."
    />
  );
}
