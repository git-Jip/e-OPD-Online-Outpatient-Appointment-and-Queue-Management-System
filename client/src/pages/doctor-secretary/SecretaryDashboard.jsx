import { Link } from "react-router-dom";

const summaryItems = [
  {
    label: "Clinic calendar",
    value: "Synced",
    description: "Schedule changes control patient booking availability.",
    tone: "from-cyan-50 to-blue-50 border-cyan-100 text-cyan-900",
  },
  {
    label: "Queue",
    value: "View",
    description: "Track the assigned doctor's current queue movement.",
    tone: "from-blue-50 to-white border-blue-100 text-blue-900",
  },
  {
    label: "Appointments",
    value: "Monitor",
    description: "Review booking status and patient visit details.",
    tone: "from-indigo-50 to-white border-indigo-100 text-indigo-900",
  },
  {
    label: "Medical requests",
    value: "Review",
    description: "Approve valid document requests for doctor preparation.",
    tone: "from-emerald-50 to-white border-emerald-100 text-emerald-900",
  },
  {
    label: "Payments",
    value: "Manage",
    description: "Record charges and verify submitted payment references.",
    tone: "from-amber-50 to-white border-amber-100 text-amber-900",
  },
  {
    label: "Priority",
    value: "Verify",
    description: "Review priority claims for the assigned doctor's queue.",
    tone: "from-violet-50 to-white border-violet-100 text-violet-900",
  },
];

const actions = [
  {
    title: "Manage schedules",
    href: "/secretary/schedules",
    description: "Update clinic hours and appointment cancellations.",
    accent: "bg-cyan-600",
  },
  {
    title: "Monitor appointments",
    href: "/secretary/appointments",
    description: "Review appointment status and visit details.",
    accent: "bg-blue-700",
  },
  {
    title: "View queue",
    href: "/secretary/queue",
    description: "Track waiting, called, serving, and completed patients.",
    accent: "bg-indigo-600",
  },
  {
    title: "Verify priority claims",
    href: "/secretary/priorities",
    description: "Review senior citizen, PWD, and pregnancy priority claims.",
    accent: "bg-violet-600",
  },
  {
    title: "Review medical requests",
    href: "/secretary/medical-requests",
    description: "Approve requests for preparation or reject invalid requests.",
    accent: "bg-emerald-600",
  },
  {
    title: "Manage payments",
    href: "/secretary/payments",
    description: "Record charges and verify payments for assigned doctor visits.",
    accent: "bg-amber-500",
  },
];

function actionCode(title) {
  return title
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.at(0))
    .join("")
    .toUpperCase();
}

export function SecretaryDashboard() {
  return (
    <section className="space-y-6">
      <div className="secretary-hero-card">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-end">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.22em] text-cyan-700">
              Doctor secretary workspace
            </p>
            <h1 className="mt-2 max-w-3xl text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">
              Keep the doctor's OPD day organized.
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">
              Manage schedules, review patient requests, monitor visits, and
              keep consultation charges in one focused workspace.
            </p>
          </div>

          <div className="rounded-xl border border-white/70 bg-white/85 p-4 shadow-sm shadow-cyan-900/10">
            <p className="text-xs font-black uppercase tracking-[0.18em] text-slate-500">
              Today's focus
            </p>
            <div className="mt-4 space-y-3">
              {["Queue visibility", "Document readiness", "Charge entry"].map(
                (item) => (
                  <div
                    key={item}
                    className="flex items-center gap-3 rounded-lg border border-cyan-100 bg-cyan-50/70 px-3 py-2"
                  >
                    <span className="h-2.5 w-2.5 rounded-full bg-cyan-600" />
                    <span className="text-sm font-bold text-slate-800">
                      {item}
                    </span>
                  </div>
                ),
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {summaryItems.map((item) => (
          <article
            key={item.label}
            className={`rounded-xl border bg-gradient-to-br p-4 shadow-sm shadow-slate-950/5 ${item.tone}`}
          >
            <p className="text-xs font-black uppercase tracking-[0.18em] opacity-70">
              {item.label}
            </p>
            <p className="mt-2 text-2xl font-black tracking-tight">
              {item.value}
            </p>
            <p className="mt-1 text-sm leading-6 text-slate-600">
              {item.description}
            </p>
          </article>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {actions.map((item) => (
          <Link key={item.href} to={item.href} className="group block">
            <article className="relative h-full overflow-hidden rounded-xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-950/5 transition hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-lg hover:shadow-cyan-950/10">
              <span
                className={`absolute inset-x-0 top-0 h-1 ${item.accent}`}
                aria-hidden="true"
              />
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <span className="grid h-11 w-11 place-items-center rounded-xl border border-cyan-100 bg-cyan-50 text-xs font-black text-cyan-800">
                    {actionCode(item.title)}
                  </span>
                  <h2 className="mt-4 text-lg font-black tracking-tight text-slate-950">
                    {item.title}
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {item.description}
                  </p>
                </div>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-black uppercase tracking-wide text-slate-500 transition group-hover:border-cyan-200 group-hover:bg-cyan-50 group-hover:text-cyan-800">
                  Open
                </span>
              </div>
            </article>
          </Link>
        ))}
      </div>
    </section>
  );
}
