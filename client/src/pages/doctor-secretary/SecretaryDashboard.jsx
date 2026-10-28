import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import {
  getDoctorAppointments,
  getSecretaryMedicalRequests,
  getSecretaryPayments,
  getSecretaryPriorityRequests,
} from "../../services/doctorModuleService.js";
import { getLocalDateText } from "../../utils/date.js";
import { isPaymentForReview } from "../../utils/payments.js";
import { summarizeSecretaryQueue } from "../../utils/secretaryQueueSummary.js";

/* Sockets are the real refresh path; this interval only covers a dropped
   connection. Slower than StaffDashboard's 15s because this issues five calls
   where that page issues two. */
const POLL_MS = 30000;

/* Matches SecretaryQueuePage, so the tile and the page it links to agree. */
const ACTIVE_QUEUE_STATUSES = ["WAITING", "CALLED", "SERVING"];

const EMPTY = { value: null, failed: false };

function settled(result) {
  return result.status === "fulfilled"
    ? { value: result.value, failed: false }
    : { value: null, failed: true };
}

function StatTile({ to, label, value, failed, detail, accent }) {
  const hasWork = accent && !failed && value > 0;

  return (
    <Link
      to={to}
      className={`group block rounded-xl border p-4 transition ${
        hasWork
          ? "border-brand-300 bg-white"
          : "border-hairline bg-white hover:border-brand-300"
      }`}
    >
      <p className="text-sm font-medium text-ink-soft">{label}</p>

      <p
        className={`mt-2 text-3xl font-semibold tracking-tight ${
          hasWork ? "text-brand-900" : "text-ink"
        }`}
      >
        {failed ? "—" : (value ?? "—")}
        {failed ? <span className="sr-only">count unavailable, could not load</span> : null}
      </p>

      <p className="mt-1 text-sm leading-6 text-ink-soft">
        {failed ? "Count unavailable right now." : detail}
      </p>
    </Link>
  );
}

function TileSkeleton() {
  return (
    <div className="rounded-xl border border-hairline bg-white p-4">
      <div className="h-3 w-24 animate-pulse rounded bg-canvas-muted" />
      <div className="mt-3 h-8 w-12 animate-pulse rounded bg-canvas-muted" />
      <div className="mt-3 h-3 w-40 animate-pulse rounded bg-canvas-muted" />
    </div>
  );
}

export function SecretaryDashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [allFailed, setAllFailed] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [announcement, setAnnouncement] = useState("");
  const loadingRef = useRef(false);

  const load = useCallback(async ({ announce = false } = {}) => {
    // The socket debounce is only 100ms globally, so a burst plus the poll
    // could otherwise stack requests.
    if (loadingRef.current) {
      return;
    }

    loadingRef.current = true;

    try {
      const today = getLocalDateText();
      const [requests, todayView, medical, priority, payments] = await Promise.allSettled([
        getDoctorAppointments({ scope: "ACTIVE" }),
        // No `scope` on purpose: completed and cancelled visits must come back
        // or the queue counts derived below would be wrong.
        getDoctorAppointments({ view: "TODAY" }),
        getSecretaryMedicalRequests({ status: "PENDING" }),
        getSecretaryPriorityRequests({ status: "PENDING", date: today }),
        getSecretaryPayments(),
      ]);

      const requestsResult = settled(requests);
      const todayResult = settled(todayView);
      const medicalResult = settled(medical);
      const priorityResult = settled(priority);
      const paymentsResult = settled(payments);

      const todayAppointments = todayResult.value?.appointments ?? [];
      const { queued, serving, nextWaiting } = summarizeSecretaryQueue(todayAppointments);

      const next = {
        upcomingAppointments: requestsResult.failed
          ? EMPTY
          : { value: (requestsResult.value?.appointments ?? []).filter((appointment) => appointment.bookingPath === "APPOINTMENT" && appointment.appointmentDate > today).length, failed: false },
        todayTotal: todayResult.failed
          ? EMPTY
          : {
              value: todayAppointments.filter(
                (appointment) => appointment.bookingPath === "APPOINTMENT",
              ).length,
              failed: false,
            },
        waiting: todayResult.failed
          ? EMPTY
          : {
              value: queued.filter((appointment) =>
                ACTIVE_QUEUE_STATUSES.includes(appointment.queue.status),
              ).length,
              failed: false,
            },
        medical: medicalResult.failed
          ? EMPTY
          : { value: medicalResult.value?.summary?.total ?? 0, failed: false },
        priority: priorityResult.failed
          ? EMPTY
          : { value: priorityResult.value?.length ?? 0, failed: false },
        payments: paymentsResult.failed
          ? EMPTY
          : { value: (paymentsResult.value ?? []).filter(isPaymentForReview).length, failed: false },
        serving: todayResult.failed ? null : (serving ?? null),
        nextWaiting: todayResult.failed ? null : (nextWaiting ?? null),
      };

      const everyCallFailed = [
        requestsResult,
        todayResult,
        medicalResult,
        priorityResult,
        paymentsResult,
      ].every((item) => item.failed);

      setData(next);
      setAllFailed(everyCallFailed);
      setLastUpdatedAt(new Date());

      // Only a refresh the user asked for is announced. Socket and poll
      // updates stay silent so nobody reading the page is interrupted.
      if (announce) {
        setAnnouncement(
          everyCallFailed
            ? "Could not refresh the dashboard."
            : `Updated. ${next.upcomingAppointments.value ?? 0} upcoming appointments.`,
        );
      }
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, []);

  useRealtimeRefresh(() => load());

  useEffect(() => {
    load();

    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        load();
      }
    }, POLL_MS);

    return () => clearInterval(timer);
  }, [load]);

  const nowServingText = data?.serving
    ? `Now serving #${data.serving.queue.queueNumber} · ${data.serving.patient.name}`
    : data?.nextWaiting
      ? `Next up #${data.nextWaiting.queue.queueNumber} · ${data.nextWaiting.patient.name}`
      : "Queue idle";

  const tiles = data
    ? [
        {
          to: "/secretary/appointments",
          label: "Upcoming appointments",
          detail: "Confirmed bookings for future dates.",
          accent: true,
          ...data.upcomingAppointments,
        },
        {
          to: "/secretary/queue",
          label: "Waiting in queue",
          detail: nowServingText,
          accent: true,
          ...data.waiting,
        },
        {
          to: "/secretary/priorities",
          label: "Priority claims",
          detail: "Senior, PWD, and pregnancy claims to verify.",
          accent: true,
          ...data.priority,
        },
        {
          to: "/secretary/appointments",
          label: "Today's appointments",
          detail: "Booked for the assigned doctor today.",
          accent: false,
          ...data.todayTotal,
        },
        {
          to: "/secretary/medical-requests",
          label: "Medical requests",
          detail: "Document requests needing review.",
          accent: true,
          ...data.medical,
        },
        {
          to: "/secretary/payments",
          label: "Payments to review",
          detail: "Charges to post and references to verify.",
          accent: true,
          ...data.payments,
        },
      ]
    : [];

  return (
    <section className="space-y-6">
      <div className="secretary-hero-card">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-end">
          <div>
            <p className="text-sm font-semibold text-(--hero-eyebrow)">
              Secretary workspace
            </p>
            <h1 className="mt-2 max-w-3xl text-3xl font-semibold tracking-tight sm:text-4xl">
              Keep the doctor's OPD day organized.
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-(--hero-body) sm:text-base">
              Everything waiting on you right now, in one place.
            </p>
          </div>

          <div className="rounded-xl border border-hairline bg-white p-4">
            <p className="text-sm font-medium text-ink-soft">
              Live queue
            </p>
            <p className="mt-2 text-lg font-semibold tracking-tight text-ink">
              {loading ? "Loading..." : nowServingText}
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
              <span className="text-xs font-semibold text-ink-soft">
                {lastUpdatedAt ? `Updated ${lastUpdatedAt.toLocaleTimeString()}` : "Updating..."}
              </span>
              <button
                type="button"
                onClick={() => load({ announce: true })}
                className="quiet-action px-3 py-2 text-xs"
              >
                Refresh
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* A persistent inline block, not `status-error`: that class is a fixed
          toast that auto-dismisses, and this is a condition the user needs to
          keep seeing. */}
      {allFailed ? (
        <div
          className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-semibold text-danger-800"
          role="alert"
        >
          The dashboard could not load any counts. Check your connection, then refresh.
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {loading && !data
          ? Array.from({ length: 6 }, (_, index) => <TileSkeleton key={index} />)
          : tiles.map((tile) => (
              <StatTile key={`${tile.to}-${tile.label}`} {...tile} />
            ))}
      </div>

      <p aria-atomic="true" aria-live="polite" className="sr-only" role="status">
        {announcement}
      </p>
    </section>
  );
}
