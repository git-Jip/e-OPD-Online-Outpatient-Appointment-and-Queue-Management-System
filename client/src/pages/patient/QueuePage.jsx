import { useEffect, useState } from "react";
import { getApiError } from "../../services/api.js";
import { getPatientQueue } from "../../services/patientService.js";

const priorityCategoryLabels = {
  SENIOR_CITIZEN: "Senior citizen",
  PERSON_WITH_DISABILITY: "Person with disability",
  PREGNANT: "Pregnancy",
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
  }, []);

  return (
    <section>
      <div className="patient-hero-card">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-300">
              Live queue
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-white">
              My queue
            </h1>
            <p className="mt-2 text-slate-300">
              Queue information refreshes automatically every 15 seconds.
            </p>
          </div>
          {lastUpdated ? (
            <p className="rounded-full border border-cyan-300/20 bg-cyan-400/10 px-3 py-1 text-xs font-bold text-cyan-200">
              Updated {lastUpdated.toLocaleTimeString()}
            </p>
          ) : null}
        </div>
      </div>

      {error ? <div className="status-error">{error}</div> : null}

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        {queues.length === 0 ? (
          <div className="patient-empty-state lg:col-span-2">
            No active queue was found. Your queue number will appear when an approved appointment enters the queue.
          </div>
        ) : (
          queues.map((queue) => (
            <article
              key={queue.id}
              className="patient-card overflow-hidden bg-gradient-to-br from-white to-cyan-50/45"
            >
              <span className="mb-5 block h-1 w-24 rounded-full bg-gradient-to-r from-cyan-500 to-blue-700" />
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-black uppercase tracking-wider text-cyan-700">
                    Queue number
                  </p>
                  <p className="mt-1 text-6xl font-black tracking-tight text-slate-950">
                    {queue.queueNumber}
                  </p>
                </div>
                <span className="rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1 text-sm font-bold text-cyan-800">
                  {queue.status}
                </span>
              </div>
              <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-slate-100 pt-5">
                <div>
                  <dt className="text-xs text-slate-500">People ahead</dt>
                  <dd className="text-xl font-black text-slate-800">
                    {queue.peopleAhead}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Currently serving</dt>
                  <dd className="text-xl font-black text-slate-800">
                    {queue.currentlyServingNumber ?? "-"}
                  </dd>
                </div>
              </dl>
              <div className="patient-info-strip mt-5">
                <p className="font-black text-slate-800">{queue.doctor.name}</p>
                <p className="text-sm text-slate-500">{queue.doctor.specialization}</p>
                {queue.priority.verificationStatus ? (
                  <p className="mt-2 text-xs font-bold text-amber-700">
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
