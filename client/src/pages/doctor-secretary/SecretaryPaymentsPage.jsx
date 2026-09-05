import { useCallback } from "react";
import { PaymentWorkspacePage } from "../common/PaymentWorkspacePage.jsx";
import {
  getDoctorAppointments,
  getDoctorPriceRules,
  getSecretaryPayments,
  saveSecretaryMedicalRequestPayment,
  saveSecretaryPayment,
  verifySecretaryPayment,
} from "../../services/doctorModuleService.js";

export function SecretaryPaymentsPage() {
  const getBillableAppointments = useCallback(
    async (filters) => {
      const result = await getDoctorAppointments(filters);
      return result.appointments;
    },
    [],
  );

  return (
    <PaymentWorkspacePage
      getAppointmentsForBilling={getBillableAppointments}
      getPaymentRecords={getSecretaryPayments}
      getPriceRules={getDoctorPriceRules}
      saveMedicalRequestPaymentRecord={saveSecretaryMedicalRequestPayment}
      savePaymentRecord={saveSecretaryPayment}
      verifyPaymentRecord={verifySecretaryPayment}
      canVerifyPayments
      recordMode="CHARGE_ONLY"
      billableStatuses={["COMPLETED"]}
      showHeaderControls={false}
      filterPaymentsByDate={false}
      autoRefreshMs={10000}
      headerEyebrow="Doctor secretary billing"
      headerTitle="Payments"
      headerDescription="Search by patient name, review consultation or medical request bills, and verify submitted payments for the assigned doctor."
    />
  );
}
