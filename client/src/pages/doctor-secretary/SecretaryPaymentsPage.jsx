import { useCallback } from "react";
import { PaymentWorkspacePage } from "../common/PaymentWorkspacePage.jsx";
import {
  generateSecretaryPaymentQr,
  getDoctorAppointments,
  getDoctorPriceRules,
  getSecretaryPaymentQrStatus,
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
      generatePaymentQr={generateSecretaryPaymentQr}
      getPaymentQrStatus={getSecretaryPaymentQrStatus}
      getPriceRules={getDoctorPriceRules}
      saveMedicalRequestPaymentRecord={saveSecretaryMedicalRequestPayment}
      savePaymentRecord={saveSecretaryPayment}
      verifyPaymentRecord={verifySecretaryPayment}
      canVerifyPayments
      recordMode="CHARGE_ONLY"
      billableStatuses={["COMPLETED"]}
      showHeaderControls={false}
      headerVariant="compact"
      filterPaymentsByDate={false}
      autoRefreshMs={10000}
      headerEyebrow="Doctor secretary billing"
      headerTitle="Payments"
      headerDescription="Review bills, record received payments, and resolve exceptional online payments for the assigned doctor."
    />
  );
}
