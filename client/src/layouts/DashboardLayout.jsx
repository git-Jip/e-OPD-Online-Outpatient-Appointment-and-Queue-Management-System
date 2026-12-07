import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DoctorAvatar } from "../components/doctor/DoctorAvatar.jsx";
import { PatientFeedbackProvider } from "../components/feedback/PatientFeedbackProvider.jsx";
import { formatDoctorName } from "../../../shared/doctorName.js";
import { isVisitProof, medicalRequestName } from "../../../shared/medicalRequestCertificates.js";
import { maxPatientMailboxSelection } from "../../../shared/patientMailbox.js";
import { Link, Outlet, useLocation } from "react-router-dom";
import { HospitalLogo } from "../components/common/HospitalLogo.jsx";
import { PwaInstallControl } from "../components/common/PwaInstall.jsx";
import { PwaOfflineStatus } from "../components/common/PwaOfflineStatus.jsx";
import { ConfirmDialog } from "../components/common/ConfirmDialog.jsx";
import { PatientRecordConnectionAction } from "../components/patient/PatientRecordConnectionAction.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useRealtimeRefresh } from "../hooks/useRealtimeRefresh.js";
import { getApiError } from "../services/api.js";
import { medicalRequestDeliveryLabel } from "../utils/medicalRequestDelivery.js";
import {
  getPatientSignupDraftForUser,
  getPatientSignupRecoveryDraftForUser,
} from "../utils/patientSignupDraft.js";
import {
  deleteReadNotifications,
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../services/operationsService.js";
import {
  downloadMedicalRequestDocument,
  deleteMailboxDocuments,
  getMedicalRequests,
  markMedicalRequestRead,
} from "../services/patientService.js";
import { DashboardTabBar } from "../components/navigation/DashboardTabBar.jsx";
import { LineIcon } from "../components/navigation/LineIcon.jsx";
import {
  getActiveNavigationItem,
  getPageTitle,
  roleNavigation,
} from "../components/navigation/dashboardNavigation.js";

function BellIcon() {
  return (
    <svg aria-hidden="true" className="h-5 w-5" fill="none" viewBox="0 0 24 24">
      <path
        d="M15 17H9m9-1v-5a6 6 0 0 0-12 0v5l-2 2h16l-2-2Zm-4 4a2 2 0 0 1-4 0"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg aria-hidden="true" className="h-5 w-5" fill="none" viewBox="0 0 24 24">
      <path
        d="M15 17l5-5-5-5M20 12H9m3 9H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h7"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}

function formatRole(role) {
  if (role === "DOCTOR_SECRETARY") return "Secretary";
  return role?.replaceAll("_", " ") ?? "User";
}

function getInitials(name) {
  return (name ?? "User")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

function getPatientDraftDisplayName(user) {
  if (user?.role !== "PATIENT" || user.profileComplete) return "";
  const draft = getPatientSignupDraftForUser(user.id) ??
    getPatientSignupRecoveryDraftForUser(user.id);
  return [draft?.details?.firstName, draft?.details?.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
}

function getMenuDisplayName(user) {
  if (user?.role === "DOCTOR") return formatDoctorName(user.displayName);
  if (user?.role !== "PATIENT") return user?.displayName;
  const profileName = [user.firstName, user.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
  return profileName || getPatientDraftDisplayName(user) || user.displayName;
}

function formatCompactLabel(value) {
  return (value ?? "")
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function getProfilePath(role) {
  if (role === "PATIENT") {
    return "/patient/profile";
  }

  if (role === "DOCTOR") {
    return "/doctor/profile";
  }

  if (role === "DOCTOR_SECRETARY") {
    return "/secretary/profile";
  }

  if (role === "OPD_STAFF") {
    return "/staff/profile";
  }

  return null;
}

function NavigationList({ navigation, pathname }) {
  const activeItem = getActiveNavigationItem(pathname, navigation);

  return (
    <div className="grid grid-cols-1 gap-1.5">
      {navigation.map((item) => {
        const isActive = activeItem?.to === item.to;

        return (
          <Link
            key={item.to}
            to={item.to}
            aria-current={isActive ? "page" : undefined}
            className={`group flex min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
              isActive
                ? "bg-accent-cta text-white"
                : "text-ink-soft hover:bg-canvas-muted hover:text-ink"
            }`}
          >
            <span
              className={`grid h-9 w-9 place-items-center rounded-lg border transition ${
                isActive
                  ? "border-white/15 bg-white/10 text-white"
                  : "border-hairline bg-white text-brand-800 group-hover:border-brand-200 group-hover:bg-brand-50"
              }`}
            >
              <LineIcon name={item.icon} className="h-4.5 w-4.5" />
            </span>
            <span className="min-w-0 truncate">{item.label}</span>
          </Link>
        );
      })}
    </div>
  );
}

function IconAction({ as: Component = "button", children, label, className = "", ...props }) {
  return (
    <Component
      aria-label={label}
      title={label}
      className={`grid h-11 w-11 place-items-center rounded-xl border border-hairline bg-white text-ink-soft transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-900 ${className}`}
      {...props}
    >
      {children}
    </Component>
  );
}

function NotificationDropdown() {
  const dropdownRef = useRef(null);
  const latestLoad = useRef(0);
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [hasReadNotifications, setHasReadNotifications] = useState(false);
  const [expandedId, setExpandedId] = useState("");
  const [loading, setLoading] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState("");

  const loadNotifications = useCallback(async () => {
    const requestId = ++latestLoad.current;
    setLoading(true);
    setError("");

    try {
      const result = await getNotifications(false);
      if (requestId !== latestLoad.current) return;
      setNotifications(result.notifications);
      setUnreadCount(result.unreadCount);
      setHasReadNotifications(result.hasReadNotifications);
    } catch (requestError) {
      if (requestId === latestLoad.current) setError(getApiError(requestError));
    } finally {
      if (requestId === latestLoad.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);
  useRealtimeRefresh(loadNotifications);

  useEffect(() => {
    function closeWhenOutside(event) {
      if (!dropdownRef.current?.contains(event.target)) {
        setOpen(false);
      }
    }

    function closeOnEscape(event) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", closeWhenOutside);
    document.addEventListener("keydown", closeOnEscape);

    return () => {
      document.removeEventListener("mousedown", closeWhenOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  async function toggleDropdown() {
    const nextOpen = !open;
    setOpen(nextOpen);

    if (nextOpen) {
      await loadNotifications();
    }
  }

  async function selectNotification(notification) {
    setExpandedId((currentId) =>
      currentId === notification.id ? "" : notification.id,
    );

    if (notification.readAt) {
      return;
    }

    setNotifications((current) =>
      current.map((item) =>
        item.id === notification.id
          ? { ...item, readAt: new Date().toISOString() }
          : item,
      ),
    );
    setUnreadCount((current) => Math.max(0, current - 1));

    try {
      await markNotificationRead(notification.id);
      setHasReadNotifications(true);
    } catch (requestError) {
      setError(getApiError(requestError));
      await loadNotifications();
    }
  }

  async function updateInbox(action) {
    setUpdating(true);
    setError("");
    try {
      await action();
      setExpandedId("");
      await loadNotifications();
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setUpdating(false);
    }
  }

  return (
    <div ref={dropdownRef} className="relative">
      <IconAction
        type="button"
        label="Notifications"
        onClick={toggleDropdown}
        aria-expanded={open}
        className="relative"
      >
        <BellIcon />
        {unreadCount > 0 ? (
          <span className="absolute -right-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full bg-danger-600 px-1.5 text-[0.65rem] font-semibold text-white ring-2 ring-white">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        ) : null}
      </IconAction>

      {open ? (
        <div className="fixed inset-x-4 top-24 z-50 flex max-h-[calc(100vh-7rem)] w-auto flex-col overflow-hidden rounded-xl border border-hairline bg-white sm:absolute sm:inset-x-auto sm:right-0 sm:top-14 sm:max-h-none sm:w-[min(calc(100vw-2rem),26rem)]">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-hairline px-4 py-3">
            <div>
              <p className="font-semibold text-ink">Notifications</p>
              <p className="text-xs font-medium text-ink-soft">
                {unreadCount === 0 ? "All caught up" : `${unreadCount} unread`}
              </p>
            </div>
            <div className="grid grid-cols-[auto_auto] items-center gap-x-2 gap-y-1">
              <button
                type="button"
                disabled={loading || updating || unreadCount === 0}
                onClick={() => updateInbox(markAllNotificationsRead)}
                className="quiet-action whitespace-nowrap px-3 py-1.5 text-xs disabled:opacity-40"
              >
                Mark all as read
              </button>
              <button
                type="button"
                disabled={loading || updating || !hasReadNotifications}
                onClick={() => updateInbox(deleteReadNotifications)}
                aria-describedby="clear-read-alerts-help"
                className="quiet-action whitespace-nowrap px-3 py-1.5 text-xs text-danger-700 enabled:hover:border-danger-200 enabled:hover:bg-danger-50 disabled:opacity-40"
              >
                Clear
              </button>
              <p id="clear-read-alerts-help" className="col-span-2 justify-self-end text-xs text-ink-soft">
                read notification only
              </p>
            </div>
          </div>

          {error ? (
            <div className="status-error">{error}</div>
          ) : null}

          <div className="max-h-[28rem] min-h-0 overflow-y-auto p-2">
            {loading ? (
              <div className="p-5 text-center text-sm font-medium text-ink-soft">
                Loading notifications...
              </div>
            ) : notifications.length === 0 ? (
              <div className="p-6 text-center text-sm text-ink-soft">
                No notifications to show.
              </div>
            ) : (
              notifications.map((notification) => {
                const isExpanded = expandedId === notification.id;
                const isUnread = !notification.readAt;

                return (
                  <button
                    key={notification.id}
                    type="button"
                    disabled={updating}
                    onClick={() => selectNotification(notification)}
                    className={`mb-2 w-full rounded-xl border p-3 text-left transition last:mb-0 ${
                      isExpanded
                        ? "border-brand-300 bg-brand-50"
                        : isUnread
                          ? "border-brand-100 bg-white hover:bg-brand-50"
                          : "border-hairline bg-white hover:bg-canvas-soft"
                    }`}
                  >
                    <span className="flex items-start gap-3">
                      <span
                        className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${
                          isUnread ? "bg-danger-500" : "bg-hairline"
                        }`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-ink-soft">
                          {notification.title}
                        </span>
                        <span className="mt-1 block text-xs text-ink-soft">
                          {new Date(notification.createdAt).toLocaleString()}
                        </span>
                        {isExpanded ? (
                          <span className="mt-3 block text-sm leading-6 text-ink">
                            {notification.message}
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function formatMailboxDate(value) {
  if (!value) {
    return "Date unavailable";
  }

  return new Date(value).toLocaleString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatMailboxDateOnly(value, fallback = "Not specified") {
  if (!value) {
    return fallback;
  }

  return new Date(`${value}T00:00:00`).toLocaleDateString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function getHospitalDateText(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );

  return `${parts.year}-${parts.month}-${parts.day}`;
}

function isExpiredMedicalCertificate(request) {
  return Boolean(
    request.requestType === "MEDICAL_CERTIFICATE" &&
      request.document?.validUntil &&
      request.document.validUntil < getHospitalDateText(),
  );
}

function formatDocumentSize(bytes) {
  if (!bytes) {
    return "Size unavailable";
  }

  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function MailboxDocumentModal({
  request,
  downloading,
  error,
  onClose,
  onDownload,
}) {
  if (!request) {
    return null;
  }

  const doctorName =
    request.releasedByDoctor?.name ??
    request.document?.uploadedByDoctor?.name ??
    request.appointment?.doctor?.name ??
    "Assigned doctor";
  const appointmentLabel = request.appointment
    ? `${request.appointment.appointmentDate} | ${
        request.appointment.bookingPath === "SCHEDULE"
          ? "Clinic queue"
          : `${request.appointment.startTime}-${request.appointment.endTime}`
      }`
    : "No appointment attached";
  const isMedicalCertificate = request.requestType === "MEDICAL_CERTIFICATE";
  const isExpired = isExpiredMedicalCertificate(request);
  const isHospitalPickup = request.deliveryMethod === "HOSPITAL_PICKUP";

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-hero/55 p-3 sm:p-6"
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="mailbox-document-title"
        className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-hairline bg-white sm:max-h-[calc(100dvh-3rem)]"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-hairline px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-800 ring-1 ring-brand-100">
              <LineIcon name="document" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-accent-700">
                Medical document
              </p>
              <h2
                id="mailbox-document-title"
                className="mt-1 text-xl font-semibold tracking-tight text-ink"
              >
                {request.requestType === "MEDICAL_CERTIFICATE" ? medicalRequestName(request) : formatCompactLabel(request.requestType)}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document details"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-xl font-medium text-ink-soft transition hover:bg-canvas-muted hover:text-ink"
          >
            ×
          </button>
        </div>

        <div className="min-h-0 overflow-y-auto px-5 py-5 sm:px-6">
          {error ? <div className="status-error mt-0">{error}</div> : null}
          <div
            className={`rounded-xl border px-4 py-3 ${
              isExpired
                ? "border-pending-200 bg-pending-50"
                : "border-success-100 bg-success-50/70"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p
                className={`font-semibold ${isExpired ? "text-pending-950" : "text-success-950"}`}
              >
                {isExpired
                  ? "This medical certificate has expired."
                  : isHospitalPickup
                    ? "Your document is ready to pick up at the hospital."
                    : "Your document is ready to download."}
              </p>
              <span
                className={`rounded-full border bg-white px-2.5 py-1 text-xs font-semibold uppercase ${
                  isExpired
                    ? "border-pending-300 text-pending-800"
                    : "border-success-200 text-success-700"
                }`}
              >
                {isExpired ? "Expired" : "Released"}
              </span>
            </div>
            {isHospitalPickup && !isExpired ? (
              <p className="mt-1 text-sm leading-6 text-success-800">
                Please visit the OPD to get your printed copy.
              </p>
            ) : null}
            {isExpired ? (
              <p className="mt-1 text-sm leading-6 text-pending-800">
                You can still download it, but the receiving organization may
                require a newly issued certificate.
              </p>
            ) : isVisitProof(request) ? <p className="mt-1 text-sm leading-6 text-success-800">Hospital-generated confirmation of a completed consultation. The attending doctor’s saved signature is applied automatically; this does not certify medical findings or fitness.</p> : isMedicalCertificate && !request.document.validUntil ? (
              <p className="mt-1 text-sm leading-6 text-success-800">
                The doctor did not specify a validity date. The receiving
                organization may still require a recently issued certificate.
              </p>
            ) : request.purpose ? (
              <p className="mt-1 text-sm leading-6 text-success-800">
                Purpose: {request.purpose}
              </p>
            ) : null}
          </div>

          <dl className="mt-5 grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">How to get it</dt>
              <dd className="mt-1 text-sm font-semibold text-ink">{medicalRequestDeliveryLabel(request.deliveryMethod)}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                From
              </dt>
              <dd className="mt-1 text-sm font-semibold text-ink">
                {isVisitProof(request) ? "Balayan Bayview Hospital and Medical Center" : doctorName}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                Released
              </dt>
              <dd className="mt-1 text-sm font-semibold text-ink">
                {formatMailboxDate(request.releasedAt)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                Appointment
              </dt>
              <dd className="mt-1 text-sm font-semibold text-ink">
                {appointmentLabel}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                File
              </dt>
              <dd className="mt-1 break-words text-sm font-semibold text-ink">
                {request.document.fileName}
                <span className="ml-2 text-xs font-medium text-ink-soft">
                  {formatDocumentSize(request.document.fileSize)}
                </span>
              </dd>
            </div>
            {isMedicalCertificate ? (
              <>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                    Issued
                  </dt>
                  <dd className="mt-1 text-sm font-semibold text-ink">
                    {formatMailboxDateOnly(
                      request.document.issuedDate,
                      "Date unavailable",
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                    Valid until
                  </dt>
                  <dd
                    className={`mt-1 text-sm font-semibold ${
                      isExpired ? "text-pending-800" : "text-ink"
                    }`}
                  >
                    {formatMailboxDateOnly(request.document.validUntil)}
                  </dd>
                </div>
              </>
            ) : null}
          </dl>
        </div>

        <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-hairline bg-canvas-soft px-5 py-4 sm:px-6">
          <button type="button" onClick={onClose} className="quiet-action">
            Close
          </button>
          <button
            type="button"
            onClick={() => onDownload(request)}
            disabled={downloading}
            className="primary-action flex items-center gap-2 disabled:opacity-50"
          >
            <LineIcon name="download" className="h-4 w-4" />
            {downloading ? "Downloading..." : "Download document"}
          </button>
        </div>
      </section>
    </div>
  );
}

function PatientMailboxDropdown() {
  const dropdownRef = useRef(null);
  const selectAllRef = useRef(null);
  const mailboxEpoch = useRef(0);
  const deletionInFlight = useRef(false);
  const [open, setOpen] = useState(false);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [downloadingId, setDownloadingId] = useState("");
  const [error, setError] = useState("");
  const [selectedDocumentIds, setSelectedDocumentIds] = useState([]);
  const [deleteTargetIds, setDeleteTargetIds] = useState([]);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const documents = requests.filter(
    (request) => request.document && request.status === "RELEASED" && request.deliveryMethod === "ONLINE",
  );
  const unreadDocuments = documents.filter((request) => !request.mailboxReadAt);
  const selectableDocuments = documents.slice(0, maxPatientMailboxSelection);
  const allSelected = selectableDocuments.length > 0 &&
    selectableDocuments.every(request => selectedDocumentIds.includes(request.id));

  useEffect(() => {
    const available = new Set(requests.filter(request => request.document && request.status === "RELEASED" &&
      request.deliveryMethod === "ONLINE").map(request => request.id));
    setSelectedDocumentIds(current => current.every(id => available.has(id))
      ? current : current.filter(id => available.has(id)));
  }, [requests]);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = selectedDocumentIds.length > 0 && !allSelected;
    }
  }, [allSelected, selectedDocumentIds.length, open]);

  const loadMailbox = useCallback(async () => {
    const requestEpoch = ++mailboxEpoch.current;
    setLoading(true);
    setError("");

    try {
      const nextRequests = await getMedicalRequests();
      if (mailboxEpoch.current === requestEpoch) setRequests(nextRequests);
    } catch (requestError) {
      if (mailboxEpoch.current === requestEpoch) setError(getApiError(requestError));
    } finally {
      if (mailboxEpoch.current === requestEpoch) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMailbox();
  }, [loadMailbox]);

  useEffect(() => {
    function closeWhenOutside(event) {
      if (deleteTargetIds.length) return;
      if (!dropdownRef.current?.contains(event.target)) {
        setOpen(false);
      }
    }

    function closeOnEscape(event) {
      if (deleteTargetIds.length) return;
      if (event.key === "Escape") {
        setOpen(false);
        setSelectedRequest(null);
      }
    }

    document.addEventListener("mousedown", closeWhenOutside);
    document.addEventListener("keydown", closeOnEscape);

    return () => {
      document.removeEventListener("mousedown", closeWhenOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [deleteTargetIds.length]);

  function selectDocument(id, checked) {
    setSelectedDocumentIds(current => checked
      ? current.length < maxPatientMailboxSelection ? [...new Set([...current, id])] : current
      : current.filter(value => value !== id));
  }

  async function deleteSelectedDocuments() {
    if (deletionInFlight.current || !deleteTargetIds.length) return;
    deletionInFlight.current = true;
    setDeleting(true);
    setDeleteError("");
    try {
      const result = await deleteMailboxDocuments(deleteTargetIds);
      const deletedIds = new Set(result.deletedIds);
      mailboxEpoch.current += 1;
      setLoading(false);
      setRequests(current => current.filter(request => !deletedIds.has(request.id)));
      setSelectedDocumentIds(current => current.filter(id => !deletedIds.has(id)));
      setSelectedRequest(current => deletedIds.has(current?.id) ? null : current);
      setDeleteTargetIds([]);
      setError("");
    } catch (requestError) {
      setDeleteError(getApiError(requestError));
    } finally {
      deletionInFlight.current = false;
      setDeleting(false);
    }
  }

  async function toggleDropdown() {
    const nextOpen = !open;
    setOpen(nextOpen);

    if (nextOpen) {
      await loadMailbox();
    }
  }

  async function downloadDocument(request) {
    setDownloadingId(request.id);
    setError("");

    try {
      const blob = await downloadMedicalRequestDocument(request.id);
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = request.document?.fileName ?? "medical-document";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setDownloadingId("");
    }
  }

  async function openDocument(request) {
    setError("");
    setOpen(false);
    setSelectedRequest(request);

    if (request.mailboxReadAt) {
      return;
    }

    const optimisticRequest = {
      ...request,
      mailboxReadAt: new Date().toISOString(),
    };
    setSelectedRequest(optimisticRequest);
    setRequests((current) =>
      current.map((item) =>
        item.id === request.id ? optimisticRequest : item,
      ),
    );

    try {
      const updatedRequest = await markMedicalRequestRead(request.id);
      setRequests((current) =>
        current.map((item) =>
          item.id === request.id ? updatedRequest : item,
        ),
      );
      setSelectedRequest((current) =>
        current?.id === request.id ? updatedRequest : current,
      );
    } catch (requestError) {
      setError(getApiError(requestError));
      setRequests((current) =>
        current.map((item) => (item.id === request.id ? request : item)),
      );
      setSelectedRequest((current) =>
        current?.id === request.id ? request : current,
      );
    }
  }

  return (
    <>
      <div ref={dropdownRef} className="relative">
        <IconAction
          type="button"
          label="Mailbox"
          onClick={toggleDropdown}
          aria-expanded={open}
          className="relative"
        >
          <LineIcon name="mailbox" />
          {unreadDocuments.length > 0 ? (
            <span className="absolute -right-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full bg-success-600 px-1.5 text-[0.65rem] font-semibold text-white ring-2 ring-white">
              {unreadDocuments.length > 9 ? "9+" : unreadDocuments.length}
            </span>
          ) : null}
        </IconAction>

        {open ? (
          <div className="fixed inset-x-4 top-24 z-50 flex max-h-[calc(100dvh-7rem)] w-auto flex-col overflow-hidden rounded-xl border border-hairline bg-white sm:absolute sm:inset-x-auto sm:right-0 sm:top-14 sm:w-[min(calc(100vw-2rem),27rem)]">
            <div className="shrink-0 border-b border-hairline px-4 py-3">
              <p className="font-semibold text-ink">Mailbox</p>
              <p className="text-xs font-medium text-ink-soft">
                {documents.length === 0
                  ? "No released documents"
                  : unreadDocuments.length === 0
                    ? `${documents.length} document${documents.length === 1 ? "" : "s"} • All read`
                    : `${unreadDocuments.length} unread • ${documents.length} total`}
              </p>
            </div>

            {error ? <div className="status-error">{error}</div> : null}

            {documents.length > 0 ? (
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-hairline bg-canvas-soft px-4 py-2.5">
                <label className="flex items-center gap-2 text-xs font-semibold text-ink">
                  <input ref={selectAllRef} type="checkbox" checked={allSelected} disabled={loading || deleting}
                    onChange={event => setSelectedDocumentIds(event.target.checked ? selectableDocuments.map(request => request.id) : [])}
                    className="h-4 w-4 accent-brand-700" />
                  {documents.length > maxPatientMailboxSelection ? `Select first ${maxPatientMailboxSelection}` : "Select all"}
                </label>
                <button type="button" disabled={!selectedDocumentIds.length || loading || deleting}
                  onClick={() => { setDeleteError(""); setDeleteTargetIds([...selectedDocumentIds]); }}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-danger-700 transition hover:bg-danger-50 disabled:cursor-not-allowed disabled:opacity-40">
                  <LineIcon name="trash" className="h-4 w-4" />
                  Delete
                </button>
              </div>
            ) : null}

            <div className="max-h-[26rem] min-h-0 divide-y divide-hairline overflow-y-auto">
              {loading ? (
                <div className="p-5 text-center text-sm font-medium text-ink-soft">
                  Loading mailbox...
                </div>
              ) : documents.length === 0 ? (
                <div className="p-6 text-center">
                  <p className="text-sm font-semibold text-ink">
                    Your mailbox is empty.
                  </p>
                  <p className="mt-1 text-sm leading-6 text-ink-soft">
                    Released medical documents will appear here.
                  </p>
                </div>
              ) : (
                documents.map((request) => (
                  <div key={request.id} className={`flex items-start gap-1 pl-4 ${request.mailboxReadAt ? "bg-white" : "bg-brand-50/40"}`}>
                    <input type="checkbox" aria-label={`Select ${request.document.fileName}`}
                      checked={selectedDocumentIds.includes(request.id)}
                      disabled={loading || deleting || (!selectedDocumentIds.includes(request.id) && selectedDocumentIds.length >= maxPatientMailboxSelection)}
                      onChange={event => selectDocument(request.id, event.target.checked)}
                      className="mt-4 h-4 w-4 shrink-0 accent-brand-700" />
                  <button
                    type="button"
                    onClick={() => openDocument(request)}
                    className="flex min-w-0 flex-1 items-start gap-3 py-3 pl-2 pr-4 text-left transition hover:bg-brand-50/70"
                  >
                    <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-800 ring-1 ring-brand-100">
                      <LineIcon name="document" className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span
                          className={`block min-w-0 flex-1 truncate text-sm ${request.mailboxReadAt ? "font-semibold text-ink" : "font-semibold text-ink"}`}
                        >
                          {request.requestType === "MEDICAL_CERTIFICATE" ? medicalRequestName(request) : formatCompactLabel(request.requestType)}
                        </span>
                        {!request.mailboxReadAt ? (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-success-600" aria-label="Unread" />
                        ) : null}
                      </span>
                      <span className="mt-0.5 block truncate text-xs font-medium text-ink-soft">
                        {request.document.fileName}
                      </span>
                      {request.deliveryMethod === "HOSPITAL_PICKUP" ? (
                        <span className="mt-1 block text-xs font-semibold text-brand-700">Ready to pick up at the hospital</span>
                      ) : null}
                      <span className="mt-1 flex items-center gap-2 text-xs text-ink-soft">
                        <span>
                          {formatMailboxDate(
                            request.releasedAt ?? request.document.uploadedAt,
                          )}
                        </span>
                        {isExpiredMedicalCertificate(request) ? (
                          <span className="rounded-full bg-pending-100 px-2 py-0.5 font-semibold uppercase text-pending-800">
                            Expired
                          </span>
                        ) : null}
                      </span>
                    </span>
                    <span className="mt-2 text-lg leading-none text-neutral-300">›</span>
                  </button>
                  </div>
                ))
              )}
            </div>

            <div className="shrink-0 border-t border-hairline bg-canvas-soft px-4 py-2.5 text-center text-xs font-semibold text-ink-soft">
              Only released online documents appear here.
            </div>
          </div>
        ) : null}
      </div>

      <ConfirmDialog open={deleteTargetIds.length > 0} title="Delete selected documents?"
        description={`${deleteTargetIds.length} document${deleteTargetIds.length === 1 ? "" : "s"} will be removed from your mailbox. Hospital copies and payment history will be kept.`}
        confirmLabel={deleteTargetIds.length === 1 ? "Delete document" : "Delete documents"}
        tone="danger" busy={deleting} error={deleteError} onConfirm={deleteSelectedDocuments}
        onCancel={() => { if (!deleting) { setDeleteTargetIds([]); setDeleteError(""); } }} />

      {selectedRequest
        ? createPortal(
            <MailboxDocumentModal
              request={selectedRequest}
              downloading={downloadingId === selectedRequest.id}
              error={error}
              onClose={() => setSelectedRequest(null)}
              onDownload={downloadDocument}
            />,
            document.body,
          )
        : null}
    </>
  );
}

function ProfileMenu({ initials, logout, profilePath, role, userName, profilePicture }) {
  const menuRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [logoutError, setLogoutError] = useState("");

  useEffect(() => {
    function closeWhenOutside(event) {
      if (!menuRef.current?.contains(event.target)) {
        setOpen(false);
      }
    }

    function closeOnEscape(event) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", closeWhenOutside);
    document.addEventListener("keydown", closeOnEscape);

    return () => {
      document.removeEventListener("mousedown", closeWhenOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  async function handleLogout() {
    setLogoutError("");
    try {
      await logout();
      setOpen(false);
    } catch {
      setLogoutError("Could not end your secure session. Try again.");
      setOpen(true);
    }
  }

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        aria-label="Open profile menu"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((current) => !current)}
        className="grid h-11 w-11 min-w-0 place-items-center rounded-xl border border-hairline bg-white transition hover:border-brand-300 hover:bg-brand-50 sm:flex sm:h-auto sm:w-auto sm:items-center sm:gap-3 sm:px-3 sm:py-2"
      >
        <div className={`grid h-9 w-9 place-items-center bg-accent-cta text-xs font-semibold text-white ${role === "DOCTOR" ? "rounded-full" : "rounded-lg"}`}>
          {role === "DOCTOR"
            ? <DoctorAvatar name={userName} picture={profilePicture} className="h-9 w-9" />
            : initials}
        </div>
        <div className="hidden max-w-44 text-right sm:block">
          <p className="truncate text-sm font-semibold text-ink-soft">{userName}</p>
          <p className="truncate text-xs text-ink-soft">{formatRole(role)}</p>
        </div>
        <svg
          aria-hidden="true"
          className={`hidden h-4 w-4 text-ink-soft transition sm:block ${
            open ? "rotate-180" : ""
          }`}
          fill="none"
          viewBox="0 0 24 24"
        >
          <path
            d="m6 9 6 6 6-6"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
          />
        </svg>
      </button>

      {open ? (
        <div
          role="menu"
          className="absolute right-0 top-14 z-50 w-56 overflow-hidden rounded-xl border border-hairline bg-white p-2"
        >
          {logoutError ? <p role="alert" className="px-3 py-2 text-sm text-danger-700">{logoutError}</p> : null}
          {/* The trigger shows name and role from sm up; below that it is a
              44px avatar, so the panel carries the identity instead. */}
          <div className="border-b border-hairline px-3 pb-2.5 pt-1 sm:hidden">
            <p className="truncate text-sm font-semibold text-ink-soft">{userName}</p>
            <p className="truncate text-xs text-ink-soft">{formatRole(role)}</p>
          </div>

          {profilePath ? (
            <Link
              to={profilePath}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold text-ink transition hover:bg-brand-50 hover:text-brand-900"
            >
              <LineIcon name="user" className="h-4 w-4" />
              Profile
            </Link>
          ) : null}
          <Link
            to="/account/security/security"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold text-ink transition hover:bg-brand-50 hover:text-brand-900"
          >
            <LineIcon name="shield" className="h-4 w-4" />
            Password and Security
          </Link>
          <PwaInstallControl menuItem onActivate={() => {
            setOpen(false);
            menuRef.current?.querySelector("button")?.focus();
          }} />
          <button
            type="button"
            role="menuitem"
            onClick={handleLogout}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-danger-700 transition hover:bg-danger-50"
          >
            <LogoutIcon />
            Log out
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function DashboardLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigation = roleNavigation[user?.role] ?? [];
  const userName = getMenuDisplayName(user);
  const initials = getInitials(userName);
  const pageTitle = getPageTitle(location.pathname, navigation);
  const profilePath = getProfilePath(user?.role);

  return (
    <div className="min-h-screen bg-canvas-muted text-ink">
      <div className="flex min-h-screen flex-col lg:flex-row">
        <aside className="hidden border-hairline bg-white lg:sticky lg:top-0 lg:z-30 lg:block lg:h-screen lg:w-80 lg:shrink-0 lg:border-r">
          <div className="px-5 py-6">
            {/* The full logo and approved short e-OPD label fit the sidebar.
                Keep an explicit home-link name for screen readers. */}
            <Link
              to="/"
              aria-label="e-OPD home"
              className="flex items-center gap-3"
            >
              <HospitalLogo plated={false} className="h-12" />
              <span className="text-xl font-semibold tracking-tight text-ink">
                e-OPD
              </span>
            </Link>
          </div>

          <nav aria-label="Primary navigation" className="lg:px-4">
            <NavigationList navigation={navigation} pathname={location.pathname} />
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="dashboard-topbar sticky top-0 z-20 border-b border-hairline bg-white/95 px-4 py-2 sm:px-6 lg:py-3">
            <div className="flex items-center justify-between gap-3 sm:gap-4">
              {/* Deliberately not an <h1>: every page under this layout renders
                  its own. This line earns its place by staying visible after
                  that heading scrolls out from under the sticky header. */}
              <p className="min-w-0 truncate text-base font-semibold tracking-tight text-ink lg:text-lg">
                {pageTitle}
              </p>

              <div className="flex shrink-0 items-center justify-end gap-2 sm:gap-3">
                <PwaOfflineStatus />
                <NotificationDropdown />
                {user?.role === "PATIENT" ? <PatientRecordConnectionAction /> : null}
                {user?.role === "PATIENT" ? <PatientMailboxDropdown /> : null}

                <ProfileMenu
                  initials={initials}
                  logout={logout}
                  profilePath={profilePath}
                  role={user?.role}
                  userName={userName}
                  profilePicture={user?.profilePicture}
                />
              </div>
            </div>
          </header>

          <main className="workspace-main dashboard-main-offset relative flex-1 px-4 py-6 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-7xl">
              <PatientFeedbackProvider><Outlet /></PatientFeedbackProvider>
            </div>
          </main>

          <DashboardTabBar navigation={navigation} pathname={location.pathname} />
        </div>
      </div>
    </div>
  );
}
