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
  headerClassName = "shared-hero-card",
  title,
  description,
  items,
  children,
  summaryItems = [],
}) {
  return (
    <section className="space-y-6">
      <div className={headerClassName}>
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div className="max-w-3xl">
            <p className="text-sm font-semibold text-(--hero-eyebrow)">
              Workspace
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
              {title}
            </h1>
            <p className="mt-3 text-sm leading-6 text-(--hero-body) sm:text-base">
              {description}
            </p>
          </div>
          <div className="rounded-full border border-success-200 bg-success-50 px-4 py-2 text-xs font-semibold text-success-700">
            System ready
          </div>
        </div>
      </div>

      {summaryItems.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {summaryItems.map((item) => (
            <article key={item.label} className="data-card">
              <p className="text-sm font-medium text-ink-soft">
                {item.label}
              </p>
              <p className="mt-2 text-2xl font-semibold tracking-tight text-ink">
                {item.value}
              </p>
              <p className="mt-1 text-sm leading-6 text-ink-soft">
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
            <article className="group h-full rounded-xl border border-hairline bg-white p-5 transition hover:border-brand-300 ">
              <div className="mb-5 flex items-center justify-between gap-3">
                <span className="grid h-11 w-11 place-items-center rounded-xl border border-brand-100 bg-brand-50 text-xs font-semibold text-brand-800">
                  {getActionCode(index, details.title)}
                </span>
                {details.href ? (
                  <span className="text-sm font-semibold text-brand-700 transition group-hover:text-brand-900">
                    Open
                  </span>
                ) : null}
              </div>
              <h2 className="text-lg font-semibold tracking-tight text-ink">
                {details.title}
              </h2>
              <p className="mt-2 text-sm leading-6 text-ink-soft">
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
