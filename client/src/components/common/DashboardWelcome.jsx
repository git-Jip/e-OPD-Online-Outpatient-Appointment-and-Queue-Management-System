import { Link } from "react-router-dom";

function getActionCode(index, title) {
  return title
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.at(0))
    .join("")
    .toUpperCase() || String(index + 1).padStart(2, "0");
}

export function DashboardWelcome({
  title,
  description,
  items,
  children,
  summaryItems = [],
}) {
  return (
    <section className="space-y-6">
      <div className="dashboard-hero-card">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div className="max-w-3xl">
            <p className="text-xs font-black uppercase tracking-[0.2em] text-cyan-300">
              Workspace
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">
              {title}
            </h1>
            <p className="mt-3 text-sm leading-6 text-slate-300 sm:text-base">
              {description}
            </p>
          </div>
          <div className="rounded-full border border-emerald-300/20 bg-emerald-400/10 px-4 py-2 text-xs font-black uppercase tracking-wide text-emerald-200">
            System ready
          </div>
        </div>
      </div>

      {summaryItems.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {summaryItems.map((item) => (
            <article key={item.label} className="data-card">
              <p className="text-xs font-black uppercase tracking-[0.18em] text-slate-500">
                {item.label}
              </p>
              <p className="mt-2 text-2xl font-black tracking-tight text-slate-950">
                {item.value}
              </p>
              <p className="mt-1 text-sm leading-6 text-slate-600">
                {item.description}
              </p>
            </article>
          ))}
        </div>
      ) : null}

      {children}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {items.map((item, index) => {
          const details =
            typeof item === "string"
              ? {
                  title: item,
                  href: null,
                  description: "This module will be built in a later step.",
                }
              : item;

          const card = (
            <article className="group h-full rounded-xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-950/5 transition hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-lg hover:shadow-slate-950/8">
              <div className="mb-5 flex items-center justify-between gap-3">
                <span className="grid h-11 w-11 place-items-center rounded-xl border border-cyan-100 bg-cyan-50 text-xs font-black text-cyan-800">
                  {getActionCode(index, details.title)}
                </span>
                {details.href ? (
                  <span className="text-sm font-black text-cyan-700 transition group-hover:text-cyan-900">
                    Open
                  </span>
                ) : null}
              </div>
              <h2 className="text-lg font-black tracking-tight text-slate-950">
                {details.title}
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                {details.description ??
                  (details.href ? "Open this module." : "Coming soon.")}
              </p>
            </article>
          );

          return details.href ? (
            <Link key={details.title} to={details.href} className="block">
              {card}
            </Link>
          ) : (
            <div key={details.title}>{card}</div>
          );
        })}
      </div>
    </section>
  );
}
