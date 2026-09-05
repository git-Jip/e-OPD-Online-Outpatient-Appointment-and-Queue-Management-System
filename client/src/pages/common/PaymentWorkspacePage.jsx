import { useCallback, useEffect, useMemo, useState } from "react";
import { getApiError } from "../../services/api.js";
import { getLocalDateText } from "../../utils/date.js";

const today = getLocalDateText();

const emptyForm = {
  appointmentId: "",
  servicePriceRuleId: "",
  subtotal: "",
  totalDiscount: "0",
  amountPaid: "",
  method: "CASH",
  paymentProvider: "",
  externalReference: "",
  paidOnsite: false,
  additionalServices: [],
};

const emptyListLoader = async () => [];
const defaultBillableStatuses = [];
const defaultHistoryPaymentStatuses = ["VERIFIED"];
const defaultWorklistPaymentStatuses = [
  "UNPAID",
  "PENDING_VERIFICATION",
  "REJECTED",
];
const emptyAdditionalService = { label: "", amount: "" };

const statusLabels = {
  PENDING_VERIFICATION: "For review",
  REFUNDED: "Refunded",
  REJECTED: "Rejected",
  UNPAID: "Unpaid",
  VERIFIED: "Verified",
};

const statusStyles = {
  PENDING_VERIFICATION: "border-amber-200 bg-amber-50 text-amber-800",
  REFUNDED: "border-violet-200 bg-violet-50 text-violet-800",
  REJECTED: "border-red-200 bg-red-50 text-red-700",
  UNPAID: "border-slate-200 bg-slate-50 text-slate-700",
  VERIFIED: "border-emerald-200 bg-emerald-50 text-emerald-800",
};

const paymentTypeFilters = [
  { label: "All", value: "ALL" },
  { label: "Appointment", value: "APPOINTMENT" },
  { label: "By schedule", value: "SCHEDULE" },
  { label: "Medical request", value: "MEDICAL_REQUEST" },
];

const iconPaths = {
  check: "M20 6 9 17l-5-5",
  money: "M4 7h16v10H4V7Zm0 3h16M7 14h4",
  plus: "M12 5v14M5 12h14",
  refresh: "M20 6v5h-5M4 18v-5h5M18.2 9A7 7 0 0 0 6.3 6.8M5.8 15a7 7 0 0 0 11.9 2.2",
  review: "M9 5h6M9 13h6M9 17h4M8 3h8l1 3h2v14H5V6h2l1-3Z",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  x: "M18 6 6 18M6 6l12 12",
};

function LineIcon({ name, className = "h-5 w-5" }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24">
      <path
        d={iconPaths[name]}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function money(value, compact = false) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: compact ? 0 : 2,
  }).format(Number(value ?? 0));
}

function methodLabel(method) {
  const labels = {
    CARD: "Card",
    CASH: "Cash",
    E_WALLET: "E-wallet",
    ONLINE: "Online",
  };

  return labels[method] ?? method?.replaceAll("_", " ") ?? "Unknown";
}

function formatStatus(status) {
  return statusLabels[status] ?? status?.replaceAll("_", " ") ?? "Unknown";
}

function formatSyncTime(date) {
  return date
    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "Not synced";
}

function asList(value) {
  return Array.isArray(value) ? value : [];
}

function appointmentPatientName(appointment) {
  return appointment?.patient?.name ?? "Unknown patient";
}

function doctorName(appointment) {
  return appointment?.doctor?.name ?? "Unknown doctor";
}

function paymentPatientName(payment) {
  return (
    payment.appointment?.patient?.name ??
    payment.medicalRequest?.patient?.name ??
    "Unknown patient"
  );
}

function paymentContext(payment) {
  if (payment.medicalRequest) {
    const requestType = formatStatus(payment.medicalRequest.requestType);
    const doctor = payment.medicalRequest.doctor?.name ?? "Assigned doctor";
    return `${requestType} | ${doctor}`;
  }

  return `${doctorName(payment.appointment)} | ${payment.appointment?.startTime ?? "No time"}`;
}

function paymentType(payment) {
  if (payment.medicalRequest) return "MEDICAL_REQUEST";
  return payment.appointment?.bookingPath === "SCHEDULE"
    ? "SCHEDULE"
    : "APPOINTMENT";
}

function paymentTypeLabel(payment) {
  return (
    paymentTypeFilters.find((filter) => filter.value === paymentType(payment))
      ?.label ?? "Payment"
  );
}

function paymentLineItems(payment) {
  return Array.isArray(payment.lineItems) ? payment.lineItems : [];
}

function paymentBillItems(payment) {
  const lineItems = paymentLineItems(payment);
  if (lineItems.length > 0) return lineItems;

  return [
    {
      id: "base-charge",
      label: payment.servicePriceRule?.name ?? "Manual charge",
      amount: payment.subtotal,
      sortOrder: 0,
    },
  ];
}

function paymentChargeFormValues(payment) {
  const existingLineItems = paymentBillItems(payment);
  const baseLineItem = existingLineItems.find((item) => item.sortOrder === 0);
  const additionalServices = existingLineItems
    .filter((item) => item.sortOrder > 0)
    .map((item) => ({
      label: item.label,
      amount: String(item.amount),
    }));

  return {
    amountPaid: "",
    externalReference: "",
    method: "CASH",
    paymentProvider: "",
    paidOnsite: false,
    servicePriceRuleId: payment.servicePriceRule?.id ?? "",
    subtotal: String(baseLineItem?.amount ?? payment.subtotal),
    totalDiscount: String(payment.totalDiscount),
    additionalServices,
  };
}

function additionalServicesMatch(left, right) {
  return (
    left.length === right.length &&
    left.every(
      (service, index) =>
        service.label === right[index]?.label &&
        service.amount === right[index]?.amount,
    )
  );
}

function StatusBadge({ status }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-1 text-xs uppercase ${
        statusStyles[status] ?? statusStyles.UNPAID
      }`}
    >
      {formatStatus(status)}
    </span>
  );
}

function FieldLabel({ children }) {
  return <span className="text-sm text-slate-700">{children}</span>;
}

function SummaryRail({ summary }) {
  const items = [
    {
      label: "For review",
      value: summary.review,
      helper: "Needs review",
      icon: "review",
    },
    {
      label: "Collected",
      value: money(summary.collected, true),
      helper: "Amount paid",
      icon: "money",
    },
    {
      label: "Verified",
      value: money(summary.verified, true),
      helper: "Confirmed payments",
      icon: "check",
    },
    {
      label: "Open balance",
      value: money(summary.balance, true),
      helper: "Remaining due",
      icon: "money",
    },
  ];

  return (
    <div className="grid gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => (
        <div key={item.label} className="bg-white p-4">
          <div className="flex items-center gap-2 text-xs uppercase tracking-wide text-slate-500">
            <LineIcon name={item.icon} className="h-4 w-4" />
            <span>{item.label}</span>
          </div>
          <p className="mt-2 truncate text-lg tabular-nums text-slate-950">
            {item.value}
          </p>
          <p className="mt-1 text-xs text-slate-500">{item.helper}</p>
        </div>
      ))}
    </div>
  );
}

function PaymentRow({
  payment,
  canSelect,
  isSelected,
  onSelect,
}) {
  const amountDue = Number(payment.amountDue ?? 0);
  const amountPaid = Number(payment.amountPaid ?? 0);
  const balance = Math.max(amountDue - amountPaid, 0);
  const helperText =
    payment.status === "UNPAID"
      ? payment.onsitePaymentRequestedAt
        ? "Pay onsite selected"
        : payment.isPosted
          ? "Posted for patient payment"
          : "For billing review"
      : payment.paidAt
        ? `Paid ${money(amountPaid)}`
        : paymentTypeLabel(payment);

  return (
    <article
      className={`border-t border-slate-100 first:border-t-0 ${
        canSelect ? "cursor-pointer hover:bg-cyan-50/60" : "hover:bg-slate-50/70"
      } ${isSelected ? "bg-cyan-50/60 ring-1 ring-inset ring-cyan-200" : ""}`}
      onClick={canSelect ? () => onSelect(payment) : undefined}
      onKeyDown={
        canSelect
          ? (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect(payment);
              }
            }
          : undefined
      }
      role={canSelect ? "button" : undefined}
      tabIndex={canSelect ? 0 : undefined}
      aria-pressed={canSelect ? isSelected : undefined}
    >
      <div className="grid gap-4 px-5 py-4 lg:grid-cols-[minmax(0,1.5fr)_0.8fr_auto] lg:items-center">
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className="truncate text-sm text-slate-950">
              {paymentPatientName(payment)}
            </p>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500">
              {paymentTypeLabel(payment)}
            </span>
          </div>
          <p className="mt-1 truncate text-sm text-slate-500">
            {paymentContext(payment)}
          </p>
        </div>

        <div className="tabular-nums">
          <p className="text-sm font-bold text-slate-950">
            {money(amountDue)}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500">
            {payment.status === "UNPAID" && !payment.isPosted
              ? helperText
              : balance > 0
                ? `${money(balance)} balance`
                : helperText}
          </p>
        </div>

        <div className="lg:justify-self-end">
          <StatusBadge status={payment.status} />
        </div>
      </div>

      {payment.rejectionReason ? (
        <div className="border-t border-red-100 bg-red-50 px-5 py-3 text-sm text-red-700">
          {payment.rejectionReason}
        </div>
      ) : null}
    </article>
  );
}

function comparePayments(left, right) {
  const priority = {
    PENDING_VERIFICATION: 0,
    UNPAID: 1,
    REJECTED: 2,
    VERIFIED: 3,
  };

  const leftPriority = priority[left.status] ?? 4;
  const rightPriority = priority[right.status] ?? 4;

  if (leftPriority !== rightPriority) {
    return leftPriority - rightPriority;
  }

  return String(
    left.appointment?.startTime ?? left.medicalRequest?.preferredDate ?? "",
  ).localeCompare(
    String(
      right.appointment?.startTime ??
        right.medicalRequest?.preferredDate ??
        "",
    ),
  );
}

export function PaymentWorkspacePage({
  getAppointmentsForBilling = emptyListLoader,
  getPaymentRecords,
  saveMedicalRequestPaymentRecord = emptyListLoader,
  savePaymentRecord = emptyListLoader,
  verifyPaymentRecord = emptyListLoader,
  getPriceRules = emptyListLoader,
  canRecordPayments = true,
  canVerifyPayments = true,
  recordMode = "PAYMENT",
  billableStatuses = defaultBillableStatuses,
  headerEyebrow = "OPD billing",
  headerTitle = "Payment workspace",
  headerDescription = "Review posted payments, verify references, and record outpatient charges.",
  showHeaderControls = true,
  filterPaymentsByDate = true,
  autoRefreshMs = 0,
  worklistPaymentStatuses = defaultWorklistPaymentStatuses,
  historyPaymentStatuses = defaultHistoryPaymentStatuses,
}) {
  const [date, setDate] = useState(today);
  const [appointments, setAppointments] = useState([]);
  const [payments, setPayments] = useState([]);
  const [priceRules, setPriceRules] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [rejectingPaymentId, setRejectingPaymentId] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [activePaymentType, setActivePaymentType] = useState("ALL");
  const [paymentView, setPaymentView] = useState("WORKLIST");
  const [selectedPaymentId, setSelectedPaymentId] = useState("");
  const [chargeEditorOpen, setChargeEditorOpen] = useState(false);
  const [onsitePaymentOpen, setOnsitePaymentOpen] = useState(false);
  const [billBreakdownOpen, setBillBreakdownOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState("");
  const [searchTerm, setSearchTerm] = useState("");

  const loadData = useCallback(async ({ silent = false } = {}) => {
    setError("");
    if (!silent) {
      setLoading(true);
    }

    try {
      const [appointmentsForDate, paymentsForDate, activePriceRules] =
        await Promise.all([
          canRecordPayments
            ? getAppointmentsForBilling({ date })
            : emptyListLoader(),
          getPaymentRecords({
            ...(filterPaymentsByDate && date ? { date } : {}),
            ...(activePaymentType === "ALL" ? {} : { type: activePaymentType }),
          }),
          canRecordPayments ? getPriceRules() : emptyListLoader(),
        ]);
      const paymentRecords = asList(paymentsForDate);
      const billable = asList(appointmentsForDate).filter(
        (appointment) =>
          appointment.status !== "CANCELLED" &&
          (billableStatuses.length === 0 ||
            billableStatuses.includes(appointment.status)),
      );

      setAppointments(billable);
      setPayments(paymentRecords);
      setPriceRules(asList(activePriceRules));
      setLastUpdated(new Date());
      const selectedPaymentStillActive = paymentRecords.some(
        (payment) =>
          payment.id === selectedPaymentId &&
          worklistPaymentStatuses.includes(payment.status),
      );
      if (recordMode === "CHARGE_ONLY" && !selectedPaymentStillActive) {
        setSelectedPaymentId("");
        setChargeEditorOpen(false);
        setOnsitePaymentOpen(false);
        setBillBreakdownOpen(false);
      }
      setForm((current) => {
        const stillAvailable = billable.some(
          (appointment) => appointment.id === current.appointmentId,
        );

        if (recordMode === "CHARGE_ONLY") {
          return selectedPaymentStillActive ? current : emptyForm;
        }

        return {
          ...current,
          appointmentId: stillAvailable
            ? current.appointmentId
            : billable[0]?.id ?? "",
        };
      });
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [
    filterPaymentsByDate,
    billableStatuses,
    activePaymentType,
    canRecordPayments,
    date,
    getAppointmentsForBilling,
    getPaymentRecords,
    getPriceRules,
    recordMode,
    selectedPaymentId,
    worklistPaymentStatuses,
  ]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!autoRefreshMs) {
      return undefined;
    }

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        loadData({ silent: true });
      }
    }, autoRefreshMs);

    return () => window.clearInterval(intervalId);
  }, [autoRefreshMs, loadData]);

  const matchingPayments = useMemo(
    () => {
      const normalizedSearchTerm = searchTerm.trim().toLowerCase();

      return payments
        .filter(
          (payment) =>
            activePaymentType === "ALL" ||
            paymentType(payment) === activePaymentType,
        )
        .filter(
          (payment) =>
            !normalizedSearchTerm ||
            paymentPatientName(payment)
              .toLowerCase()
              .includes(normalizedSearchTerm),
        );
    },
    [activePaymentType, payments, searchTerm],
  );

  const viewCounts = useMemo(
    () =>
      matchingPayments.reduce(
        (counts, payment) => ({
          history:
            counts.history +
            (historyPaymentStatuses.includes(payment.status) ? 1 : 0),
          worklist:
            counts.worklist +
            (worklistPaymentStatuses.includes(payment.status) ? 1 : 0),
        }),
        { history: 0, worklist: 0 },
      ),
    [historyPaymentStatuses, matchingPayments, worklistPaymentStatuses],
  );

  const filteredPayments = useMemo(
    () =>
      matchingPayments
        .filter((payment) =>
          paymentView === "HISTORY"
            ? historyPaymentStatuses.includes(payment.status)
            : worklistPaymentStatuses.includes(payment.status),
        )
        .sort(comparePayments),
    [
      historyPaymentStatuses,
      matchingPayments,
      paymentView,
      worklistPaymentStatuses,
    ],
  );

  const selectedReviewPayment = useMemo(
    () =>
      payments.find((payment) => payment.id === selectedPaymentId) ??
      payments.find((payment) => payment.appointment?.id === form.appointmentId) ??
      null,
    [form.appointmentId, payments, selectedPaymentId],
  );

  const summary = useMemo(
    () =>
      filteredPayments.reduce(
        (totals, payment) => {
          const amountDue = Number(payment.amountDue ?? 0);
          const amountPaid = Number(payment.amountPaid ?? 0);

          return {
            balance: totals.balance + Math.max(amountDue - amountPaid, 0),
            collected: totals.collected + amountPaid,
            records: totals.records + 1,
            rejected:
              totals.rejected + (payment.status === "REJECTED" ? 1 : 0),
            review:
              totals.review +
              (payment.status === "PENDING_VERIFICATION" ||
              (payment.status === "UNPAID" && !payment.isPosted)
                ? 1
                : 0),
            unpaid: totals.unpaid + (payment.status === "UNPAID" ? 1 : 0),
            verified:
              totals.verified +
              (payment.status === "VERIFIED" ? amountPaid : 0),
            verifiedCount:
              totals.verifiedCount + (payment.status === "VERIFIED" ? 1 : 0),
          };
        },
        {
          balance: 0,
          collected: 0,
          records: 0,
          rejected: 0,
          review: 0,
          unpaid: 0,
          verified: 0,
          verifiedCount: 0,
        },
      ),
    [filteredPayments],
  );

  const selectedAppointment = useMemo(
    () =>
      appointments.find((appointment) => appointment.id === form.appointmentId) ??
      selectedReviewPayment?.appointment,
    [appointments, form.appointmentId, selectedReviewPayment],
  );
  const isChargeOnly = recordMode === "CHARGE_ONLY";
  const selectedPaymentCanEditCharge =
    isChargeOnly &&
    paymentView === "WORKLIST" &&
    Boolean(
      selectedReviewPayment?.appointment || selectedReviewPayment?.medicalRequest,
    ) &&
    ["UNPAID", "REJECTED"].includes(selectedReviewPayment.status);
  const selectedPaymentCanReview =
    isChargeOnly &&
    paymentView === "WORKLIST" &&
    canVerifyPayments &&
    selectedReviewPayment?.status === "PENDING_VERIFICATION";
  const showChargeEditor = selectedPaymentCanEditCharge && chargeEditorOpen;
  const showOnsitePaymentForm =
    selectedPaymentCanEditCharge && onsitePaymentOpen;
  const hasSelectedReviewTarget = Boolean(
    selectedReviewPayment || selectedAppointment,
  );
  const selectedPatientName = selectedReviewPayment
    ? paymentPatientName(selectedReviewPayment)
    : appointmentPatientName(selectedAppointment);
  const selectedPatientContext = selectedReviewPayment
    ? paymentContext(selectedReviewPayment)
    : selectedAppointment
      ? `${doctorName(selectedAppointment)} | ${selectedAppointment.startTime}${
          selectedAppointment.endTime ? ` - ${selectedAppointment.endTime}` : ""
        }`
      : "";
  const selectedTypeLabel = selectedReviewPayment
    ? paymentTypeLabel(selectedReviewPayment)
    : selectedAppointment?.bookingPath === "SCHEDULE"
      ? "By schedule"
      : "Appointment";
  const selectedAmountDue = Number(selectedReviewPayment?.amountDue ?? 0);
  const selectedAmountPaid = Number(selectedReviewPayment?.amountPaid ?? 0);
  const selectedBalance = Math.max(selectedAmountDue - selectedAmountPaid, 0);
  const selectedPaymentIsMedicalRequest = Boolean(
    selectedReviewPayment?.medicalRequest,
  );
  const canSaveSelectedCharge = Boolean(
    form.appointmentId || selectedReviewPayment?.medicalRequest?.id,
  );
  const billingPriceRules = useMemo(
    () =>
      selectedPaymentIsMedicalRequest
        ? priceRules.filter((rule) => rule.code?.startsWith("REQUEST_"))
        : isChargeOnly
        ? priceRules.filter((rule) => !rule.code?.startsWith("REQUEST_"))
        : priceRules,
    [isChargeOnly, priceRules, selectedPaymentIsMedicalRequest],
  );
  const selectedPriceRule = useMemo(
    () => billingPriceRules.find((rule) => rule.id === form.servicePriceRuleId),
    [billingPriceRules, form.servicePriceRuleId],
  );

  const additionalServicesTotal = useMemo(
    () =>
      form.additionalServices.reduce(
        (total, service) => total + Number(service.amount || 0),
        0,
      ),
    [form.additionalServices],
  );
  const computedSubtotal = Number(form.subtotal || 0) + additionalServicesTotal;
  const computedDue = Math.max(
    computedSubtotal - Number(form.totalDiscount || 0),
    0,
  );

  useEffect(() => {
    if (!isChargeOnly || !form.paidOnsite) return;

    const nextAmountPaid = String(computedDue);
    setForm((current) =>
      current.amountPaid === nextAmountPaid
        ? current
        : { ...current, amountPaid: nextAmountPaid },
    );
  }, [computedDue, form.paidOnsite, isChargeOnly]);

  useEffect(() => {
    if (!isChargeOnly || !form.appointmentId) return;

    const existingPayment = payments.find(
      (payment) =>
        payment.appointment?.id === form.appointmentId &&
        ["UNPAID", "REJECTED"].includes(payment.status),
    );
    if (!existingPayment) return;

    const nextValues = paymentChargeFormValues(existingPayment);
    setForm((current) => {
      if (current.appointmentId !== form.appointmentId) return current;
      const blankChargeForm =
        current.servicePriceRuleId === "" &&
        current.subtotal === "" &&
        current.totalDiscount === "0" &&
        current.amountPaid === "" &&
        current.externalReference === "" &&
        current.method === "CASH" &&
        current.paymentProvider === "" &&
        !current.paidOnsite &&
        current.additionalServices.length === 0;
      if (!blankChargeForm) return current;
      if (
        current.servicePriceRuleId === nextValues.servicePriceRuleId &&
        current.subtotal === nextValues.subtotal &&
        current.totalDiscount === nextValues.totalDiscount &&
        current.amountPaid === nextValues.amountPaid &&
        current.externalReference === nextValues.externalReference &&
        current.method === nextValues.method &&
        current.paymentProvider === nextValues.paymentProvider &&
        current.paidOnsite === nextValues.paidOnsite &&
        additionalServicesMatch(
          current.additionalServices,
          nextValues.additionalServices,
        )
      ) {
        return current;
      }

      return { ...current, ...nextValues };
    });
  }, [form.appointmentId, isChargeOnly, payments]);

  function updateForm(event) {
    const { name, value } = event.target;
    setForm((current) => {
      if (name === "appointmentId" && isChargeOnly) {
        const existingPayment = payments.find(
          (payment) =>
            payment.appointment?.id === value &&
            ["UNPAID", "REJECTED"].includes(payment.status),
        );

        if (existingPayment) {
          return {
            ...current,
            appointmentId: value,
            ...paymentChargeFormValues(existingPayment),
          };
        }

        return {
          ...emptyForm,
          appointmentId: value,
        };
      }

      if (name === "paidOnsite") {
        const checked = event.target.checked;
        return {
          ...current,
          paidOnsite: checked,
          amountPaid: checked ? String(computedDue) : "",
          externalReference: checked ? current.externalReference : "",
          method: checked ? current.method : "CASH",
          paymentProvider: checked ? current.paymentProvider : "",
        };
      }

      if (name === "method" && value === "CASH") {
        return {
          ...current,
          method: value,
          paymentProvider: "",
        };
      }

      if (name === "servicePriceRuleId") {
        const rule = billingPriceRules.find(
          (priceRule) => priceRule.id === value,
        );
        return {
          ...current,
          servicePriceRuleId: value,
          subtotal: rule ? String(rule.amount) : current.subtotal,
        };
      }

      return { ...current, [name]: value };
    });
  }

  function addAdditionalService() {
    setForm((current) => ({
      ...current,
      additionalServices: [
        ...current.additionalServices,
        { ...emptyAdditionalService },
      ],
    }));
  }

  function removeAdditionalService(index) {
    setForm((current) => ({
      ...current,
      additionalServices: current.additionalServices.filter(
        (_service, serviceIndex) => serviceIndex !== index,
      ),
    }));
  }

  function updateAdditionalService(index, field, value) {
    setForm((current) => ({
      ...current,
      additionalServices: current.additionalServices.map((service, serviceIndex) =>
        serviceIndex === index ? { ...service, [field]: value } : service,
      ),
    }));
  }

  function searchPayments(event) {
    event.preventDefault();
    setSearchTerm(searchDraft);
  }

  function getSelectedChargeForm() {
    if (
      (selectedReviewPayment?.appointment?.id ||
        selectedReviewPayment?.medicalRequest?.id) &&
      ["UNPAID", "REJECTED"].includes(selectedReviewPayment.status)
    ) {
      return {
        ...emptyForm,
        appointmentId: selectedReviewPayment.appointment?.id ?? "",
        ...paymentChargeFormValues(selectedReviewPayment),
      };
    }

    return emptyForm;
  }

  function resetSelectedChargeForm() {
    setForm(getSelectedChargeForm());
  }

  function openChargeEditor() {
    setChargeEditorOpen(true);
    setOnsitePaymentOpen(false);
    setForm(getSelectedChargeForm());
  }

  function closeChargeEditor() {
    setChargeEditorOpen(false);
    resetSelectedChargeForm();
  }

  function openOnsitePayment() {
    setChargeEditorOpen(false);
    setOnsitePaymentOpen(true);
    setForm((current) => ({
      ...current,
      paidOnsite: true,
      amountPaid: String(computedDue),
    }));
  }

  function closeOnsitePayment() {
    setOnsitePaymentOpen(false);
    resetSelectedChargeForm();
  }

  function selectPaymentForChargeReview(payment) {
    setSelectedPaymentId(payment.id);
    setChargeEditorOpen(false);
    setOnsitePaymentOpen(false);
    setBillBreakdownOpen(false);
    setRejectingPaymentId("");
    setRejectionReason("");
    setMessage("");
    setError("");

    if (
      (payment.appointment?.id || payment.medicalRequest?.id) &&
      ["UNPAID", "REJECTED"].includes(payment.status)
    ) {
      setForm((current) => ({
        ...current,
        appointmentId: payment.appointment?.id ?? "",
        ...paymentChargeFormValues(payment),
      }));
      return;
    }

    setForm(emptyForm);
  }

  async function submitPayment(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");

    try {
      const additionalServices = form.additionalServices
        .map((service) => ({
          label: service.label.trim(),
          amount: Number(service.amount),
        }))
        .filter((service) => service.label && service.amount > 0);

      const paymentPayload = {
        ...form,
        amountPaid:
          isChargeOnly && !form.paidOnsite ? 0 : Number(form.amountPaid),
        method: form.method,
        paymentProvider:
          isChargeOnly && !form.paidOnsite ? "" : form.paymentProvider,
        externalReference:
          isChargeOnly && !form.paidOnsite ? "" : form.externalReference,
        subtotal: computedSubtotal,
        totalDiscount: Number(form.totalDiscount),
        lineItems: additionalServices,
      };

      if (selectedReviewPayment?.medicalRequest?.id) {
        await saveMedicalRequestPaymentRecord(
          selectedReviewPayment.medicalRequest.id,
          paymentPayload,
        );
      } else {
        await savePaymentRecord(form.appointmentId, paymentPayload);
      }
      setMessage(
        isChargeOnly
          ? "Charge saved. The patient payment total has been updated."
          : "Payment record saved.",
      );
      setForm((current) => ({
        ...emptyForm,
        appointmentId: isChargeOnly ? "" : current.appointmentId,
      }));
      setSelectedPaymentId("");
      setChargeEditorOpen(false);
      setOnsitePaymentOpen(false);
      setBillBreakdownOpen(false);
      await loadData();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setSaving(false);
    }
  }

  async function review(paymentId, decision, reason = "") {
    if (decision === "REJECTED" && reason.trim().length < 3) {
      setError("Enter a rejection reason before rejecting the payment.");
      return;
    }

    setError("");
    setMessage("");

    try {
      await verifyPaymentRecord(paymentId, {
        rejectionReason: reason,
        status: decision,
      });
      setMessage(`Payment marked ${formatStatus(decision).toLowerCase()}.`);
      if (isChargeOnly) {
        setForm(emptyForm);
        setSelectedPaymentId("");
        setChargeEditorOpen(false);
        setOnsitePaymentOpen(false);
        setBillBreakdownOpen(false);
      }
      setRejectingPaymentId("");
      setRejectionReason("");
      await loadData();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  return (
    <section className="space-y-4">
      <div className="secretary-hero-card">
        <div
          className={`grid gap-4 ${
            showHeaderControls
              ? "lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end"
              : ""
          }`}
        >
          <div>
            <p className="text-xs uppercase tracking-[0.18em] text-cyan-700">
              {headerEyebrow}
            </p>
            <h1 className="mt-1 text-2xl font-medium tracking-tight text-slate-950">
              {headerTitle}
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-500">
              {headerDescription}
            </p>
          </div>

          {showHeaderControls ? (
            <div className="flex flex-wrap items-end gap-3 lg:justify-end">
              <label className="w-44">
                <FieldLabel>Visit date</FieldLabel>
                <input
                  type="date"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                  className="aesthetic-input mt-1 py-2.5"
                />
              </label>
              <button
                type="button"
                onClick={() => loadData()}
                disabled={loading}
                className="quiet-action inline-flex items-center gap-2 rounded-lg py-2.5 disabled:opacity-50"
              >
                <LineIcon name="refresh" className="h-4 w-4" />
                {loading ? "Refreshing" : "Refresh"}
              </button>
            </div>
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <span>Updated {formatSyncTime(lastUpdated)}</span>
          <span className="h-1 w-1 rounded-full bg-slate-300" />
          <span>{summary.review} for review</span>
          <span className="h-1 w-1 rounded-full bg-slate-300" />
          <span>
            {paymentView === "HISTORY" ? "History" : "Worklist"} view
          </span>
          <span className="h-1 w-1 rounded-full bg-slate-300" />
          <span>{filteredPayments.length} records</span>
        </div>
      </div>

      {message ? <div className="status-success">{message}</div> : null}
      {error ? <div className="status-error">{error}</div> : null}

      <div
        className={`grid gap-5 xl:items-start ${
          canRecordPayments
            ? "xl:grid-cols-[minmax(0,1.45fr)_minmax(23rem,0.85fr)]"
            : ""
        }`}
      >
        <section className="overflow-hidden rounded-xl border border-cyan-100 bg-white shadow-sm shadow-cyan-950/5">
          <div className="space-y-4 border-b border-slate-100 p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-[0.18em] text-slate-500">
                  Payment worklist
                </p>
                <h2 className="mt-1 text-xl font-medium tracking-tight text-slate-950">
                  Records and verification
                </h2>
              </div>

              <div className="flex flex-wrap items-center justify-start gap-3 lg:justify-end">
                <form
                  onSubmit={searchPayments}
                  className="flex flex-wrap items-center gap-2"
                >
                  <select
                    aria-label="Payment type"
                    value={activePaymentType}
                    onChange={(event) => {
                      setActivePaymentType(event.target.value);
                      setSelectedPaymentId("");
                      setChargeEditorOpen(false);
                      setOnsitePaymentOpen(false);
                      setBillBreakdownOpen(false);
                      setRejectingPaymentId("");
                      setRejectionReason("");
                      setForm(emptyForm);
                    }}
                    className="aesthetic-input h-10 w-44 rounded-lg py-2 text-sm"
                  >
                    {paymentTypeFilters.map((filter) => (
                      <option key={filter.value} value={filter.value}>
                        {filter.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="search"
                    value={searchDraft}
                    onChange={(event) => {
                      setSearchDraft(event.target.value);
                      setSearchTerm(event.target.value);
                    }}
                    className="aesthetic-input h-10 w-52 rounded-lg py-2 text-sm"
                    placeholder="Search patient name"
                  />
                  <button
                    type="submit"
                    className="primary-action h-10 rounded-lg px-4 py-2 text-sm"
                  >
                    Search
                  </button>
                </form>
                <button
                  type="button"
                  aria-pressed={paymentView === "HISTORY"}
                  onClick={() => {
                    const nextView =
                      paymentView === "HISTORY" ? "WORKLIST" : "HISTORY";
                    setPaymentView(nextView);
                    setRejectingPaymentId("");
                    setRejectionReason("");
                    setSelectedPaymentId("");
                    setChargeEditorOpen(false);
                    setOnsitePaymentOpen(false);
                    setBillBreakdownOpen(false);
                    setForm(emptyForm);
                  }}
                  className={`h-10 rounded-lg border px-3 py-2 text-sm font-bold ${
                    paymentView === "HISTORY"
                      ? "border-cyan-600 bg-cyan-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  History ({viewCounts.history})
                </button>
              </div>
            </div>

            <SummaryRail summary={summary} />
          </div>

          <div className="hidden grid-cols-[minmax(0,1.5fr)_0.8fr_auto] gap-4 border-b border-slate-100 bg-slate-50 px-5 py-3 text-xs uppercase tracking-wide text-slate-500 lg:grid">
            <span>Patient</span>
            <span>Amount due</span>
            <span className="text-right">Status</span>
          </div>

          {loading ? (
            <div className="p-8 text-sm text-slate-500">
              Loading payment records...
            </div>
          ) : filteredPayments.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm text-slate-700">No payment records found.</p>
              <p className="mt-1 text-sm text-slate-500">
                {paymentView === "HISTORY"
                  ? "Verified payments will appear here after review."
                  : showHeaderControls
                  ? "Change the date or refresh the worklist."
                  : "Records will appear here after completed consultations or submitted medical requests."}
              </p>
            </div>
          ) : (
            filteredPayments.map((payment) => (
              <PaymentRow
                key={payment.id}
                payment={payment}
                canSelect={
                  paymentView === "WORKLIST" &&
                  isChargeOnly &&
                  ["UNPAID", "PENDING_VERIFICATION", "REJECTED"].includes(
                    payment.status,
                  )
                }
                isSelected={payment.id === selectedPaymentId}
                onSelect={selectPaymentForChargeReview}
              />
            ))
          )}
        </section>

        {canRecordPayments ? (
          <form
            onSubmit={submitPayment}
            className="rounded-xl border border-cyan-100 bg-gradient-to-br from-white to-cyan-50/35 shadow-sm shadow-cyan-950/5 xl:sticky xl:top-24"
          >
          <div className="border-b border-slate-100 p-5">
            <div>
              <p className="text-xs uppercase tracking-[0.18em] text-slate-500">
                Payment entry
              </p>
              <h2 className="mt-1 text-xl font-medium tracking-tight text-slate-950">
                {isChargeOnly ? "Charge review" : "New receipt"}
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                {isChargeOnly
                  ? "Select a patient from the payment worklist to review and adjust the final charge."
                  : "Select the visit, enter the charge, then save the payment record."}
              </p>
            </div>
          </div>

          <div className="space-y-5 p-5">
            {!isChargeOnly ? (
              <label className="sm:col-span-2 xl:col-span-1">
                <FieldLabel>Appointment</FieldLabel>
                <select
                  required
                  name="appointmentId"
                  value={form.appointmentId}
                  onChange={updateForm}
                  className="aesthetic-input mt-1 rounded-lg"
                >
                  <option value="">Select appointment</option>
                  {appointments.map((appointment) => (
                    <option key={appointment.id} value={appointment.id}>
                      {appointment.startTime} |{" "}
                      {appointmentPatientName(appointment)} |{" "}
                      {doctorName(appointment)}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <div className="border-y border-slate-100 py-4">
              {hasSelectedReviewTarget ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs uppercase tracking-wide text-slate-500">
                        Patient review
                      </p>
                      <p className="mt-1 truncate text-sm font-bold text-slate-950">
                        {selectedPatientName}
                      </p>
                      <p className="mt-1 truncate text-xs text-slate-500">
                        {selectedPatientContext}
                      </p>
                    </div>
                    <span className="rounded-full border border-cyan-100 bg-cyan-50 px-3 py-1 text-xs font-bold text-cyan-700">
                      {selectedTypeLabel}
                    </span>
                  </div>
                  {selectedReviewPayment ? (
                    <div className="mt-4 rounded-lg border border-slate-100 bg-white p-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs uppercase tracking-wide text-slate-500">
                          Bill summary
                        </span>
                        <StatusBadge status={selectedReviewPayment.status} />
                      </div>
                      {selectedReviewPayment.status === "UNPAID" &&
                      !selectedReviewPayment.isPosted ? (
                        <p className="mt-3 rounded-lg border border-amber-100 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">
                          Not visible in the patient's payment list until the
                          bill is saved.
                        </p>
                      ) : null}
                      <div className="mt-3 flex items-end justify-between gap-4">
                        <span className="text-sm text-slate-500">
                          Amount due
                        </span>
                        <span className="tabular-nums text-2xl font-black text-slate-950">
                          {money(selectedAmountDue)}
                        </span>
                      </div>
                      <div className="mt-3 grid gap-2 text-sm">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-slate-500">Amount paid</span>
                          <span className="font-bold tabular-nums text-slate-950">
                            {money(selectedAmountPaid)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-slate-500">Balance</span>
                          <span
                            className={`font-bold tabular-nums ${
                              selectedBalance > 0
                                ? "text-amber-700"
                                : "text-emerald-700"
                            }`}
                          >
                            {money(selectedBalance)}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setBillBreakdownOpen((currentOpen) => !currentOpen)
                        }
                        className="mt-3 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50"
                      >
                        {billBreakdownOpen
                          ? "Hide breakdown"
                          : `View breakdown (${paymentBillItems(selectedReviewPayment).length})`}
                      </button>
                      {billBreakdownOpen ? (
                        <div className="mt-3 space-y-3 border-t border-slate-100 pt-3 text-sm">
                          <div className="space-y-2">
                            {paymentBillItems(selectedReviewPayment).map(
                              (item) => (
                                <div
                                  key={item.id ?? `${item.label}-${item.sortOrder}`}
                                  className="flex items-center justify-between gap-3"
                                >
                                  <span className="min-w-0 truncate text-slate-600">
                                    {item.label}
                                  </span>
                                  <span className="shrink-0 font-bold tabular-nums text-slate-950">
                                    {money(item.amount)}
                                  </span>
                                </div>
                              ),
                            )}
                          </div>
                          <div className="grid gap-1 border-t border-slate-100 pt-2">
                            <span className="text-xs uppercase tracking-wide text-slate-500">
                              Reference
                            </span>
                            <span className="text-slate-700">
                              {selectedReviewPayment.paidAt
                                ? methodLabel(selectedReviewPayment.method)
                                : selectedReviewPayment.onsitePaymentRequestedAt
                                  ? "Pay onsite selected"
                                  : "Not paid yet"}
                              {selectedReviewPayment.externalReference
                                ? ` | ${selectedReviewPayment.externalReference}`
                                : ""}
                            </span>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {selectedPaymentCanEditCharge ? (
                    <div className="mt-4 grid gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={openChargeEditor}
                        className="rounded-lg border border-cyan-200 bg-white px-3 py-2 text-sm font-bold text-cyan-700 hover:bg-cyan-50"
                      >
                        Edit bill
                      </button>
                      <button
                        type="button"
                        onClick={openOnsitePayment}
                        className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm font-bold text-amber-700 hover:bg-amber-50"
                      >
                        Record payment
                      </button>
                    </div>
                  ) : null}

                  {selectedPaymentCanReview ? (
                    <div className="mt-4 rounded-lg border border-amber-100 bg-amber-50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-xs uppercase tracking-wide text-amber-800">
                            Payment review
                          </p>
                          <p className="mt-1 text-sm text-amber-900">
                            Confirm or reject the payment submitted by the
                            patient.
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingPaymentId(selectedReviewPayment.id);
                              setRejectionReason("");
                            }}
                            className="rounded-md border border-red-200 bg-white px-3 py-2 text-sm text-red-700 hover:bg-red-50"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              review(selectedReviewPayment.id, "VERIFIED")
                            }
                            className="rounded-md bg-gradient-to-r from-cyan-600 to-blue-700 px-3 py-2 text-sm font-bold text-white shadow-sm shadow-blue-700/20 hover:from-cyan-700 hover:to-blue-800"
                          >
                            Verify
                          </button>
                        </div>
                      </div>

                      {rejectingPaymentId === selectedReviewPayment.id ? (
                        <div className="mt-3 grid gap-3">
                          <label>
                            <FieldLabel>Rejection reason</FieldLabel>
                            <input
                              value={rejectionReason}
                              onChange={(event) =>
                                setRejectionReason(event.target.value)
                              }
                              className="mt-1 w-full rounded-md border border-red-200 bg-white px-3 py-2.5 text-sm text-slate-950 outline-none focus:ring-4 focus:ring-red-100"
                              placeholder="Reference number does not match"
                            />
                          </label>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setRejectingPaymentId("");
                                setRejectionReason("");
                              }}
                              className="rounded-md border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                review(
                                  selectedReviewPayment.id,
                                  "REJECTED",
                                  rejectionReason,
                                )
                              }
                              className="rounded-md bg-red-700 px-4 py-2.5 text-sm text-white"
                            >
                              Confirm reject
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="text-sm text-slate-500">
                  Select a patient visit to review and adjust the charge.
                </p>
              )}
            </div>

          </div>
          {showChargeEditor ? (
            <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/35 p-4">
              <div
                aria-modal="true"
                role="dialog"
                className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl shadow-slate-950/20"
              >
                <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-5">
                  <div>
                    <p className="text-xs uppercase tracking-[0.18em] text-cyan-700">
                      Edit bill
                    </p>
                    <h3 className="mt-1 text-lg font-bold text-slate-950">
                      {selectedPatientName}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={closeChargeEditor}
                    className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                    aria-label="Close edit bill"
                    title="Close"
                  >
                    <LineIcon name="x" className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-5 p-5">
                  <div>
                    <p className="text-xs uppercase tracking-wide text-slate-500">
                      Bill details
                    </p>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <label className="sm:col-span-2">
                        <FieldLabel>
                          {selectedPaymentIsMedicalRequest
                            ? "Medical request fee"
                            : "Base consultation fee"}
                        </FieldLabel>
                        <select
                          name="servicePriceRuleId"
                          value={form.servicePriceRuleId}
                          onChange={updateForm}
                          className="aesthetic-input mt-1 rounded-lg"
                        >
                          <option value="">Manual charge</option>
                          {billingPriceRules.map((rule) => (
                            <option key={rule.id} value={rule.id}>
                              {rule.name} | {money(rule.amount)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label>
                        <FieldLabel>Subtotal</FieldLabel>
                        <input
                          required
                          min="0"
                          step="0.01"
                          type="number"
                          name="subtotal"
                          value={form.subtotal}
                          onChange={updateForm}
                          readOnly={Boolean(selectedPriceRule)}
                          className="aesthetic-input mt-1 rounded-lg"
                        />
                      </label>

                      <label>
                        <FieldLabel>Discount</FieldLabel>
                        <input
                          required
                          min="0"
                          step="0.01"
                          type="number"
                          name="totalDiscount"
                          value={form.totalDiscount}
                          onChange={updateForm}
                          className="aesthetic-input mt-1 rounded-lg"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="border-y border-slate-100 py-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs uppercase tracking-wide text-slate-500">
                          Additional services
                        </p>
                        <p className="mt-1 text-sm text-slate-500">
                          Add billable services or adjustments when needed.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={addAdditionalService}
                        className="quiet-action inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm"
                      >
                        <LineIcon name="plus" className="h-4 w-4" />
                        Add
                      </button>
                    </div>

                    {form.additionalServices.length > 0 ? (
                      <div className="mt-3 space-y-3">
                        {form.additionalServices.map((service, index) => (
                          <div
                            key={index}
                            className="grid grid-cols-[minmax(0,1fr)_7rem_auto] gap-2"
                          >
                            <input
                              value={service.label}
                              onChange={(event) =>
                                updateAdditionalService(
                                  index,
                                  "label",
                                  event.target.value,
                                )
                              }
                              className="aesthetic-input rounded-lg"
                              placeholder="Service name"
                            />
                            <input
                              min="0"
                              step="0.01"
                              type="number"
                              value={service.amount}
                              onChange={(event) =>
                                updateAdditionalService(
                                  index,
                                  "amount",
                                  event.target.value,
                                )
                              }
                              className="aesthetic-input rounded-lg"
                              placeholder="Amount"
                            />
                            <button
                              type="button"
                              onClick={() => removeAdditionalService(index)}
                              className="grid h-11 w-11 place-items-center rounded-lg border border-red-200 bg-white text-red-700 hover:bg-red-50"
                              aria-label="Remove additional service"
                              title="Remove additional service"
                            >
                              <LineIcon name="trash" className="h-4 w-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-500">
                        No additional services added.
                      </p>
                    )}
                  </div>

                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="flex items-center justify-between gap-4 text-sm">
                      <span className="text-slate-500">Subtotal</span>
                      <span className="tabular-nums text-slate-700">
                        {money(computedSubtotal)}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-4">
                      <span className="text-sm text-slate-500">Amount due</span>
                      <span className="tabular-nums text-lg font-black text-slate-950">
                        {money(computedDue)}
                      </span>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={closeChargeEditor}
                      className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      disabled={saving || !canSaveSelectedCharge}
                      className="primary-action rounded-lg px-5 py-2.5 text-sm disabled:opacity-60"
                    >
                      {saving ? "Saving..." : "Save bill"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {showOnsitePaymentForm ? (
            <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/35 p-4">
              <div
                aria-modal="true"
                role="dialog"
                className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl shadow-slate-950/20"
              >
                <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-5">
                  <div>
                    <p className="text-xs uppercase tracking-[0.18em] text-amber-700">
                      Onsite payment
                    </p>
                    <h3 className="mt-1 text-lg font-bold text-slate-950">
                      {selectedPatientName}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={closeOnsitePayment}
                    className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                    aria-label="Close onsite payment"
                    title="Close"
                  >
                    <LineIcon name="x" className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-5 p-5">
                  <div className="rounded-lg bg-amber-50 p-3">
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-sm text-amber-900">Amount due</span>
                      <span className="tabular-nums text-lg font-black text-slate-950">
                        {money(computedDue)}
                      </span>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label>
                      <FieldLabel>Amount paid</FieldLabel>
                      <input
                        required
                        min="0"
                        step="0.01"
                        type="number"
                        name="amountPaid"
                        value={form.amountPaid}
                        onChange={updateForm}
                        className="aesthetic-input mt-1 rounded-lg bg-white"
                      />
                    </label>
                    <label>
                      <FieldLabel>Method</FieldLabel>
                      <select
                        name="method"
                        value={form.method}
                        onChange={updateForm}
                        className="aesthetic-input mt-1 rounded-lg bg-white"
                      >
                        <option value="CASH">Cash</option>
                        <option value="CARD">Card</option>
                        <option value="E_WALLET">E-wallet</option>
                        <option value="ONLINE">Online</option>
                      </select>
                    </label>
                    {form.method !== "CASH" ? (
                      <label>
                        <FieldLabel>Provider</FieldLabel>
                        <input
                          name="paymentProvider"
                          value={form.paymentProvider}
                          onChange={updateForm}
                          className="aesthetic-input mt-1 rounded-lg bg-white"
                          placeholder="GCash, Maya, bank"
                        />
                      </label>
                    ) : null}
                    <label>
                      <FieldLabel>Reference</FieldLabel>
                      <input
                        name="externalReference"
                        value={form.externalReference}
                        onChange={updateForm}
                        className="aesthetic-input mt-1 rounded-lg bg-white"
                        placeholder="Optional"
                      />
                    </label>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={closeOnsitePayment}
                      className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      disabled={saving || !canSaveSelectedCharge}
                      className="primary-action rounded-lg px-5 py-2.5 text-sm disabled:opacity-60"
                    >
                      {saving ? "Saving..." : "Save payment"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </form>
        ) : null}
      </div>
    </section>
  );
}
