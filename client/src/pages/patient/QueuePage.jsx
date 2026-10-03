import { useEffect, useState } from "react";
import { getApiError } from "../../services/api.js";
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh.js";
import { StatusBadge } from "../../components/common/StatusBadge.jsx";
import { getPatientQueue } from "../../services/patientService.js";

const priorityCategoryLabels = {
  SENIOR_CITIZEN: "Senior citizen",
  PERSON_WITH_DISABILITY: "Person with disability",
  PREGNANT: "Pregnancy",
};

const queueLaneLabels = {
  APPOINTMENT: "Booked appointment line",
  SCHEDULE: "Same-day schedule line",
};

const priorityStatusLabels = {
  PENDING: "Pending verification at the clinic",
  APPROVED: "Approved",
  REJECTED: "Not approved",
};

export function QueuePage() {
  const [queues, setQueues] = useState([]);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [realtimeRevision, setRealtimeRevision] = useState(0);

  useRealtimeRefresh(() => setRealtimeRevision((current) => current + 1));

  useEffect(() => {
    let active = true;

    async function refreshQueue() {
      try {
        const result = await getPatientQueue();
        if (active) {
          setQueues(result);
          setLastUpdated(new Date());
          setError("");
        }
      } catch (requestError) {
        if (active) {
          setError(getApiError(requestError));
        }
      }
    }

    refreshQueue();
    const interval = window.setInterval(refreshQueue, 15000);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [realtimeRevision]);

  return (
    <section>
      <div className="patient-hero-card">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-accent-700">
              Live queue
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink">
              My queue
            </h1>
            <p className="mt-2 text-ink-soft">
              Queue information refreshes automatically every 15 seconds.
            </p>
          </div>
          {lastUpdated ? (
            <p className="rounded-full border border-brand-300/20 bg-brand-400/10 px-3 py-1 text-xs font-semibold text-brand-700">
              Updated {lastUpdated.toLocaleTimeString()}
            </p>
          ) : null}
        </div>
      </div>

      {error ? <div className="status-error">{error}</div> : null}

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        {queues.length === 0 ? (
          <div className="patient-empty-state lg:col-span-2">
            No active queue was found. For an approved appointment, your queue number appears after clinic check-in.
          </div>
        ) : (
          queues.map((queue) => (
            <article
              key={queue.id}
              className="patient-card overflow-hidden bg-white"
            >
              <span className="mb-5 block h-1 w-24 rounded-full bg-accent-cta" />
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-wider text-brand-700">
                    Queue number
                  </p>
                  <p className="mt-1 text-6xl font-semibold tracking-tight text-ink">
                    {queue.queueNumber}
                  </p>
                </div>
                <StatusBadge kind="queue" size="md" status={queue.status} />
              </div>
              <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-hairline pt-5">
                <div>
                  <dt className="text-xs text-ink-soft">People ahead in your line</dt>
                  <dd className="text-xl font-semibold text-ink">
                    {queue.peopleAhead}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-soft">Currently serving</dt>
                  <dd className="text-xl font-semibold text-ink">
                    {queue.currentlyServingNumber ?? "-"}
                  </dd>
                </div>
              </dl>
              <div className="patient-info-strip mt-5">
                <p className="font-semibold text-ink">{queue.doctor.name}</p>
                <p className="text-sm text-ink-soft">{queue.doctor.specialization}</p>
                {queue.lane ? (
                  <p className="mt-2 text-xs font-semibold text-ink-soft">
                    {queueLaneLabels[queue.lane] ?? queue.lane}
                  </p>
                ) : null}
                {queue.priority.verificationStatus ? (
                  <p className="mt-2 text-xs font-semibold text-pending-700">
                    {priorityCategoryLabels[queue.priority.category] ?? "Priority"} priority:{" "}
                    {priorityStatusLabels[queue.priority.verificationStatus] ?? queue.priority.verificationStatus}
                  </p>
                ) : null}
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
