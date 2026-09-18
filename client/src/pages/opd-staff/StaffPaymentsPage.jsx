import { PaymentWorkspacePage } from "../common/PaymentWorkspacePage.jsx";
import { getStaffPayments } from "../../services/staffService.js";

export function StaffPaymentsPage() {
  return (
    <PaymentWorkspacePage
      getPaymentRecords={getStaffPayments}
      canVerifyPayments={false}
      worklistPaymentStatuses={["PENDING_VERIFICATION"]}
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
