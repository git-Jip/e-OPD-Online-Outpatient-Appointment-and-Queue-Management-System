import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext.jsx";
import { getApiError } from "../services/api.js";
import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../services/operationsService.js";
import {
  downloadMedicalRequestDocument,
  getMedicalRequests,
} from "../services/patientService.js";

const roleNavigation = {
  PATIENT: [
    { label: "Dashboard", mobileLabel: "Home", to: "/patient/dashboard", icon: "dashboard" },
    { label: "Queue", to: "/patient/queue", icon: "queue" },
    { label: "Book appointment", mobileLabel: "Book", to: "/patient/appointments/new", icon: "plus" },
    { label: "Medical requests", mobileLabel: "Docs", to: "/patient/medical-requests", icon: "document" },
    { label: "Payments", mobileLabel: "Pay", to: "/patient/payments", icon: "payment" },
    { label: "History", to: "/patient/appointments", icon: "calendar" },
  ],
  DOCTOR: [
    { label: "Dashboard", to: "/doctor/dashboard", icon: "dashboard" },
    { label: "Schedules", to: "/doctor/schedules", icon: "calendar" },
    { label: "Appointments", to: "/doctor/appointments", icon: "clipboard" },
    { label: "Medical requests", to: "/doctor/medical-requests", icon: "document" },
  ],
  DOCTOR_SECRETARY: [
    { label: "Dashboard", to: "/secretary/dashboard", icon: "dashboard" },
    { label: "Schedules", to: "/secretary/schedules", icon: "calendar" },
    { label: "Appointments", to: "/secretary/appointments", icon: "clipboard" },
    { label: "Queue", to: "/secretary/queue", icon: "queue" },
    { label: "Priority", to: "/secretary/priorities", icon: "shield" },
    { label: "Patients", to: "/secretary/patients", icon: "users" },
    { label: "Medical requests", to: "/secretary/medical-requests", icon: "document" },
    { label: "Payments", to: "/secretary/payments", icon: "payment" },
  ],
  OPD_STAFF: [
    { label: "Dashboard", to: "/staff/dashboard", icon: "dashboard" },
    { label: "Patients", to: "/staff/patients", icon: "users" },
    { label: "Walk-ins", to: "/staff/walk-ins", icon: "userPlus" },
    { label: "Appointments", to: "/staff/appointments", icon: "calendar" },
    { label: "Payments", to: "/staff/payments", icon: "payment" },
    { label: "Reports", to: "/staff/reports", icon: "chart" },
  ],
  ADMIN: [
    { label: "Dashboard", to: "/admin/dashboard", icon: "dashboard" },
    { label: "Users", to: "/admin/users", icon: "users" },
    { label: "Privileges", to: "/admin/privileges", icon: "shield" },
    { label: "Price rules", to: "/admin/price-rules", icon: "payment" },
    { label: "Audit trail", to: "/admin/audit-trail", icon: "clipboard" },
    { label: "Backups", to: "/admin/backups", icon: "archive" },
    { label: "Archives", to: "/admin/archives", icon: "folder" },
  ],
};

const iconPaths = {
  archive: "M5 8h14M7 8v10h10V8M9 12h6M6 4h12l1 4H5l1-4Z",
  calendar: "M7 3v4M17 3v4M4 9h16M6 5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z",
  chart: "M5 19V9M12 19V5M19 19v-7M4 19h16",
  clipboard: "M9 5h6M9 13h6M9 17h4M8 3h8l1 3h2v14H5V6h2l1-3Z",
  dashboard: "M4 5h7v7H4V5Zm9 0h7v4h-7V5ZM4 14h7v5H4v-5Zm9-3h7v8h-7v-8Z",
  download: "M12 4v10m0 0 4-4m-4 4-4-4M5 18v2h14v-2",
  document: "M7 3h7l4 4v14H7V3Zm7 0v5h5M9 13h6M9 17h6",
  folder: "M3 7h7l2 2h9v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z",
  mailbox: "M4 6h16v12H4V6Zm0 2 8 5 8-5",
  payment: "M4 7h16v10H4V7Zm0 3h16M7 14h4",
  plus: "M12 5v14M5 12h14",
  queue: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  shield: "M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6l7-3Z",
  user: "M20 21a8 8 0 0 0-16 0m12-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  userPlus: "M15 19a6 6 0 0 0-12 0m9-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm5 5v6m-3-3h6",
  users: "M17 21a5 5 0 0 0-10 0m10-10a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4 10a4 4 0 0 0-3-3.87M18 5.13A4 4 0 0 1 18 13",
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

function matchesNavigationItem(pathname, item) {
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

function getActiveNavigationItem(pathname, navigation) {
  return navigation
    .filter((item) => matchesNavigationItem(pathname, item))
    .sort((a, b) => b.to.length - a.to.length)[0];
}

function getPageTitle(pathname, navigation) {
  const activeItem = getActiveNavigationItem(pathname, navigation);

  if (pathname === "/notifications") {
    return "Notifications";
  }

  if (pathname.endsWith("/profile")) {
    return "Profile";
  }

  return activeItem?.label ?? "Dashboard";
}

function NavigationList({ navigation, pathname }) {
  const activeItem = getActiveNavigationItem(pathname, navigation);

  return (
    <div className="grid grid-cols-3 gap-2 px-4 py-3 sm:flex sm:overflow-x-auto lg:grid lg:grid-cols-1 lg:gap-1.5 lg:overflow-visible lg:px-0 lg:py-0">
      {navigation.map((item) => {
        const isActive = activeItem?.to === item.to;

        return (
          <Link
            key={item.to}
            to={item.to}
            aria-current={isActive ? "page" : undefined}
            className={`group flex min-w-0 items-center gap-2 rounded-xl px-2 py-2 text-xs font-bold transition sm:shrink-0 sm:gap-3 sm:px-3 sm:py-2.5 sm:text-sm lg:shrink ${
              isActive
                ? "bg-gradient-to-r from-cyan-600 to-blue-700 text-white shadow-sm shadow-blue-700/20"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-950"
            }`}
          >
            <span
              className={`grid h-9 w-9 place-items-center rounded-lg border transition ${
                isActive
                  ? "border-white/15 bg-white/10 text-white"
                  : "border-slate-200 bg-white text-cyan-800 group-hover:border-cyan-200 group-hover:bg-cyan-50"
              }`}
            >
              <LineIcon name={item.icon} className="h-4.5 w-4.5" />
            </span>
            <span className="min-w-0 truncate sm:hidden">
              {item.mobileLabel ?? item.label}
            </span>
            <span className="hidden whitespace-nowrap sm:inline">{item.label}</span>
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
      className={`grid h-11 w-11 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-sm shadow-slate-950/5 transition hover:-translate-y-0.5 hover:border-cyan-300 hover:bg-cyan-50 hover:text-cyan-900 ${className}`}
      {...props}
    >
      {children}
    </Component>
  );
}

function NotificationDropdown() {
  const dropdownRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [expandedId, setExpandedId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const result = await getNotifications(false);
      setNotifications(result.notifications);
      setUnreadCount(result.unreadCount);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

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
    } catch (requestError) {
      setError(getApiError(requestError));
      await loadNotifications();
    }
  }

  async function readAll() {
    try {
      await markAllNotificationsRead();
      setExpandedId("");
      await loadNotifications();
    } catch (requestError) {
      setError(getApiError(requestError));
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
          <span className="absolute -right-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full bg-rose-600 px-1.5 text-[0.65rem] font-black text-white ring-2 ring-white">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        ) : null}
      </IconAction>

      {open ? (
        <div className="fixed inset-x-4 top-24 z-50 max-h-[calc(100vh-7rem)] w-auto overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl shadow-slate-950/15 sm:absolute sm:inset-x-auto sm:right-0 sm:top-14 sm:max-h-none sm:w-[min(calc(100vw-2rem),26rem)]">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <div>
              <p className="font-black text-slate-950">Notifications</p>
              <p className="text-xs font-medium text-slate-500">
                {unreadCount === 0 ? "All caught up" : `${unreadCount} unread`}
              </p>
            </div>
            <button
              type="button"
              disabled={unreadCount === 0}
              onClick={readAll}
              className="quiet-action px-3 py-1.5 text-xs disabled:opacity-40"
            >
              Mark all read
            </button>
          </div>

          {error ? (
            <div className="m-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</div>
          ) : null}

          <div className="max-h-[28rem] overflow-y-auto p-2">
            {loading ? (
              <div className="p-5 text-center text-sm font-medium text-slate-500">
                Loading notifications...
              </div>
            ) : notifications.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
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
                    onClick={() => selectNotification(notification)}
                    className={`mb-2 w-full rounded-xl border p-3 text-left transition last:mb-0 ${
                      isExpanded
                        ? "border-cyan-300 bg-cyan-50"
                        : isUnread
                          ? "border-cyan-100 bg-white hover:bg-cyan-50"
                          : "border-slate-100 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <span className="flex items-start gap-3">
                      <span
                        className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${
                          isUnread ? "bg-rose-500" : "bg-slate-300"
                        }`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-slate-900">
                          {notification.title}
                        </span>
                        <span className="mt-1 block text-xs text-slate-500">
                          {new Date(notification.createdAt).toLocaleString()}
                        </span>
                        {isExpanded ? (
                          <span className="mt-3 block text-sm leading-6 text-slate-700">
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

function PatientMailboxDropdown() {
  const dropdownRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(false);
  const [expandedId, setExpandedId] = useState("");
  const [downloadingId, setDownloadingId] = useState("");
  const [error, setError] = useState("");

  const documents = requests.filter(
    (request) =>
      request.document &&
      ["READY_FOR_RELEASE", "RELEASED"].includes(request.status),
  );

  const loadMailbox = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const nextRequests = await getMedicalRequests();
      setRequests(nextRequests);
    } catch (requestError) {
      setError(getApiError(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMailbox();
  }, [loadMailbox]);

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

  return (
    <div ref={dropdownRef} className="relative">
      <IconAction
        type="button"
        label="Mailbox"
        onClick={toggleDropdown}
        aria-expanded={open}
        className="relative"
      >
        <LineIcon name="mailbox" />
        {documents.length > 0 ? (
          <span className="absolute -right-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full bg-emerald-600 px-1.5 text-[0.65rem] font-black text-white ring-2 ring-white">
            {documents.length > 9 ? "9+" : documents.length}
          </span>
        ) : null}
      </IconAction>

      {open ? (
        <div className="fixed inset-x-4 top-24 z-50 max-h-[calc(100vh-7rem)] w-auto overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl shadow-slate-950/15 sm:absolute sm:inset-x-auto sm:right-0 sm:top-14 sm:max-h-none sm:w-[min(calc(100vw-2rem),27rem)]">
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
            <div>
              <p className="font-black text-slate-950">Mailbox</p>
              <p className="text-xs font-medium text-slate-500">
                {documents.length === 0
                  ? "No released documents"
                  : `${documents.length} document${documents.length === 1 ? "" : "s"} ready`}
              </p>
            </div>
            <Link to="/patient/medical-requests" className="quiet-action px-3 py-1.5 text-xs">
              View all
            </Link>
          </div>

          {error ? (
            <div className="m-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</div>
          ) : null}

          <div className="max-h-[28rem] overflow-y-auto p-2">
            {loading ? (
              <div className="p-5 text-center text-sm font-medium text-slate-500">
                Loading mailbox...
              </div>
            ) : documents.length === 0 ? (
              <div className="p-6 text-center">
                <p className="text-sm font-bold text-slate-800">
                  No documents ready for download.
                </p>
                <p className="mt-1 text-sm leading-6 text-slate-500">
                  Released medical certificates and request documents will appear here.
                </p>
              </div>
            ) : (
              documents.map((request) => {
                const isExpanded = expandedId === request.id;

                return (
                  <article
                    key={request.id}
                    className={`mb-2 rounded-xl border transition last:mb-0 ${
                      isExpanded
                        ? "border-cyan-300 bg-cyan-50"
                        : "border-slate-100 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedId((currentId) =>
                          currentId === request.id ? "" : request.id,
                        )
                      }
                      aria-expanded={isExpanded}
                      className="flex w-full items-start justify-between gap-3 p-3 text-left"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-black uppercase tracking-[0.16em] text-cyan-700">
                          {formatCompactLabel(request.requestType)}
                        </span>
                        <span className="mt-1 block truncate text-sm font-black text-slate-950">
                          {request.document.fileName}
                        </span>
                        <span className="mt-1 block text-xs leading-5 text-slate-500">
                          {formatCompactLabel(request.status)}
                          {request.document.uploadedAt
                            ? ` - Uploaded ${new Date(request.document.uploadedAt).toLocaleDateString()}`
                            : ""}
                        </span>
                      </span>
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white text-cyan-800 shadow-sm shadow-cyan-950/10">
                        <LineIcon name="document" className="h-4 w-4" />
                      </span>
                    </button>

                    {isExpanded ? (
                      <div className="border-t border-cyan-100 px-3 pb-3 pt-2">
                        {request.appointment ? (
                          <p className="text-xs leading-5 text-slate-600">
                            {request.appointment.appointmentDate} with{" "}
                            {request.appointment.doctor.name}
                          </p>
                        ) : (
                          <p className="text-xs leading-5 text-slate-600">
                            No appointment attached to this document request.
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={() => downloadDocument(request)}
                          disabled={downloadingId === request.id}
                          className="primary-action mt-3 flex w-full items-center justify-center gap-2 px-3 py-2.5 text-sm disabled:opacity-50"
                        >
                          <LineIcon name="download" className="h-4 w-4" />
                          {downloadingId === request.id
                            ? "Downloading..."
                            : "Download"}
                        </button>
                      </div>
                    ) : null}
                  </article>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ProfileMenu({ initials, logout, profilePath, role, userName }) {
  const menuRef = useRef(null);
  const [open, setOpen] = useState(false);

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
    setOpen(false);
    await logout();
  }

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        aria-label="Open profile menu"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((current) => !current)}
        className="flex min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-2 py-2 shadow-sm shadow-slate-950/5 transition hover:-translate-y-0.5 hover:border-cyan-300 hover:bg-cyan-50 sm:gap-3 sm:px-3"
      >
        <div className="grid h-9 w-9 place-items-center rounded-lg bg-gradient-to-br from-cyan-500 to-blue-700 text-xs font-black text-white shadow-sm shadow-blue-700/20">
          {initials}
        </div>
        <div className="hidden max-w-44 text-right sm:block">
          <p className="truncate text-sm font-bold text-slate-900">{userName}</p>
          <p className="truncate text-xs text-slate-500">{formatRole(role)}</p>
        </div>
        <svg
          aria-hidden="true"
          className={`hidden h-4 w-4 text-slate-400 transition sm:block ${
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
          className="absolute right-0 top-14 z-50 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white p-2 shadow-2xl shadow-slate-950/15"
        >
          {profilePath ? (
            <Link
              to={profilePath}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-cyan-50 hover:text-cyan-900"
            >
              <LineIcon name="user" className="h-4 w-4" />
              Profile
            </Link>
          ) : null}
          <button
            type="button"
            role="menuitem"
            onClick={handleLogout}
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-bold text-red-700 transition hover:bg-red-50"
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
  const initials = getInitials(user?.displayName);
  const pageTitle = getPageTitle(location.pathname, navigation);
  const profilePath = getProfilePath(user?.role);

  return (
    <div className="min-h-screen bg-slate-100 text-slate-950">
      <div className="flex min-h-screen flex-col lg:flex-row">
        <aside className="z-30 border-b border-slate-200 bg-white lg:sticky lg:top-0 lg:h-screen lg:w-80 lg:shrink-0 lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between gap-4 px-5 py-4 lg:block lg:px-5 lg:py-6">
            <Link to="/" className="flex items-center gap-3">
              <span className="brand-mark h-11 w-11 text-xl">+</span>
              <span className="min-w-0">
                <span className="block text-xl font-black tracking-tight text-slate-950">
                  e-OPD
                </span>
                <span className="block text-xs font-semibold leading-5 text-slate-500">
                  Balayan Bayview Hospital and Medical Center
                </span>
              </span>
            </Link>

            <span className="rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1 text-xs font-black uppercase tracking-wide text-cyan-800 lg:mt-5 lg:inline-block">
              {formatRole(user?.role)}
            </span>
          </div>

          <nav aria-label="Primary navigation" className="lg:px-4">
            <NavigationList navigation={navigation} pathname={location.pathname} />
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-4 py-3 shadow-sm shadow-slate-950/5 backdrop-blur sm:px-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <div className="min-w-0">
                <p className="text-xs font-black uppercase tracking-[0.22em] text-cyan-700">
                  {formatRole(user?.role)}
                </p>
                <h1 className="text-xl font-black tracking-tight text-slate-950 sm:text-2xl">
                  {pageTitle}
                </h1>
              </div>

              <div className="flex shrink-0 items-center justify-end gap-2 sm:gap-3">
                <NotificationDropdown />
                {user?.role === "PATIENT" ? <PatientMailboxDropdown /> : null}

                <ProfileMenu
                  initials={initials}
                  logout={logout}
                  profilePath={profilePath}
                  role={user?.role}
                  userName={user?.displayName}
                />
              </div>
            </div>
          </header>

          <main className="relative flex-1 px-4 py-6 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-7xl">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
