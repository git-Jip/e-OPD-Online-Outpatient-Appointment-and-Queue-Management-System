import { useCallback, useEffect, useState } from "react";
import { getApiError } from "../../services/api.js";
import {
  createPriorityRequest,
  getQueueSessions,
  getStaffDoctors,
  updateQueueSessionStatus,
  updateQueueStatus,
} from "../../services/staffService.js";
import { getLocalDateText } from "../../utils/date.js";

const today = getLocalDateText();
const nextActions = {
  WAITING: ["CALLED", "SKIPPED", "CANCELLED"],
  CALLED: ["SERVING", "SKIPPED", "CANCELLED"],
  SERVING: ["COMPLETED", "CANCELLED"],
  SKIPPED: ["CALLED", "CANCELLED"],
};

function getAvailableActions(
  entryStatus,
  sessionStatus,
  currentlyServingNumber,
) {
  const actions = nextActions[entryStatus] ?? [];

  if (sessionStatus === "CLOSED") {
    return [];
  }

  if (sessionStatus === "PAUSED") {
    return actions.filter((action) => action !== "CALLED");
  }

  return actions.filter(
    (action) =>
      action !== "CALLED" ||
      currentlyServingNumber === null ||
      currentlyServingNumber === 0,
  );
}

export function StaffQueuePage() {
  const [sessions, setSessions] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [date, setDate] = useState(today);
  const [doctorId, setDoctorId] = useState("");
  const [prioritySelections, setPrioritySelections] = useState({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadQueue = useCallback(async () => {
    try {
      setSessions(
        await getQueueSessions({
          date,
          ...(doctorId ? { doctorId } : {}),
        }),
      );
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }, [date, doctorId]);

  useEffect(() => {
    getStaffDoctors()
      .then(setDoctors)
      .catch((requestError) => setError(getApiError(requestError)));
  }, []);

  useEffect(() => {
    loadQueue();
    const timer = window.setInterval(loadQueue, 10000);
    return () => window.clearInterval(timer);
  }, [loadQueue]);

  async function changeQueue(queueId, status) {
    setError("");
    try {
      await updateQueueStatus(queueId, status);
      setMessage(`Queue entry marked ${status.toLowerCase()}.`);
      await loadQueue();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  async function changeSession(sessionId, status) {
    setError("");
    try {
      await updateQueueSessionStatus(sessionId, status);
      setMessage(`Queue session is now ${status.toLowerCase()}.`);
      await loadQueue();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  async function requestPriority(queueId) {
    const category =
      prioritySelections[queueId] ?? "SENIOR_CITIZEN";
    setError("");
    try {
      await createPriorityRequest(queueId, category);
      setMessage("Priority request created and awaiting manual verification.");
      await loadQueue();
    } catch (requestError) {
      setError(getApiError(requestError));
    }
  }

  return (
    <section>
      <h1 className="text-3xl font-bold text-slate-900">Queue management</h1>
      <p className="mt-2 text-slate-600">
        Call, serve, complete, or skip queue entries. The board refreshes every
        10 seconds.
      </p>
      {message ? (
        <div className="mt-5 rounded-xl bg-emerald-50 p-3 text-emerald-700">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="mt-5 rounded-xl bg-red-50 p-3 text-red-700">{error}</div>
      ) : null}

      <div className="mt-6 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2">
        <input
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2"
        />
        <select
          value={doctorId}
          onChange={(event) => setDoctorId(event.target.value)}
          className="rounded-xl border border-slate-300 px-3 py-2"
        >
          <option value="">All doctors</option>
          {doctors.map((doctor) => (
            <option key={doctor.id} value={doctor.id}>
              {doctor.name}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-6 grid gap-6">
        {sessions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
            No queue sessions for this date.
          </div>
        ) : (
          sessions.map((session) => (
            <article
              key={session.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">
                    {session.doctor.name}
                  </h2>
                  <p className="text-sm text-slate-500">
                    {session.doctor.specialization}
                    {session.doctor.roomNumber
                      ? ` | Room ${session.doctor.roomNumber}`
                      : ""}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-cyan-700">
                    Currently serving:{" "}
                    {session.currentlyServingNumber
                      ? `#${session.currentlyServingNumber}`
                      : "None"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold">
                    {session.status}
                  </span>
                  {session.status === "OPEN" ? (
                    <button
                      type="button"
                      onClick={() => changeSession(session.id, "PAUSED")}
                      className="text-sm font-semibold text-amber-700"
                    >
                      Pause
                    </button>
                  ) : null}
                  {session.status === "PAUSED" ? (
                    <button
                      type="button"
                      onClick={() => changeSession(session.id, "OPEN")}
                      className="text-sm font-semibold text-emerald-700"
                    >
                      Resume
                    </button>
                  ) : null}
                  {session.status !== "CLOSED" ? (
                    <button
                      type="button"
                      onClick={() => changeSession(session.id, "CLOSED")}
                      className="text-sm font-semibold text-red-600"
                    >
                      Close
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="mt-5 grid gap-3">
                {session.entries.map((entry) => (
                  <div
                    key={entry.id}
                    className={`rounded-xl border p-4 ${
                      entry.priority?.status === "APPROVED"
                        ? "border-amber-300 bg-amber-50"
                        : "border-slate-200"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="flex gap-4">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-cyan-100 text-lg font-bold text-cyan-800">
                          {entry.queueNumber}
                        </div>
                        <div>
                          <p className="font-bold text-slate-900">
                            {entry.patient.name}
                          </p>
                          <p className="text-sm text-slate-500">
                            {entry.patient.contactNumber}
                          </p>
                          {entry.priority ? (
                            <p className="mt-1 text-xs font-semibold text-amber-800">
                              {entry.priority.category.replaceAll("_", " ")} |{" "}
                              {entry.priority.status}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">
                        {entry.status}
                      </span>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-2">
                      {getAvailableActions(
                        entry.status,
                        session.status,
                        session.currentlyServingNumber,
                      ).map(
                        (action) => (
                          <button
                            key={action}
                            type="button"
                            onClick={() => changeQueue(entry.id, action)}
                            className={`rounded-lg px-3 py-2 text-xs font-semibold ${
                              ["CANCELLED", "SKIPPED"].includes(action)
                                ? "border border-red-300 text-red-600"
                                : "bg-cyan-700 text-white"
                            }`}
                          >
                            {action.charAt(0) + action.slice(1).toLowerCase()}
                          </button>
                        ),
                      )}
                    </div>

                    {!entry.priority &&
                    ["WAITING", "CALLED"].includes(entry.status) ? (
                      <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-200 pt-3">
                        <select
                          value={
                            prioritySelections[entry.id] ??
                            "SENIOR_CITIZEN"
                          }
                          onChange={(event) =>
                            setPrioritySelections((current) => ({
                              ...current,
                              [entry.id]: event.target.value,
                            }))
                          }
                          className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                        >
                          <option value="SENIOR_CITIZEN">
                            Senior citizen
                          </option>
                          <option value="PERSON_WITH_DISABILITY">PWD</option>
                          <option value="PREGNANT">Pregnant</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => requestPriority(entry.id)}
                          className="text-xs font-semibold text-amber-700 hover:underline"
                        >
                          Submit priority claim
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
