import { LineIcon } from "../navigation/LineIcon.jsx";

export function PageHeader({
  icon = "clipboard",
  title,
  description,
  eyebrow,
  actions,
  filters,
  meta,
  className = "",
}) {
  return (
    <header className={`min-w-0 pt-2 ${className}`}>
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-brand-100 bg-brand-50 text-brand-800">
            <LineIcon name={icon} className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            {eyebrow ? (
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-brand-800">
                {eyebrow}
              </p>
            ) : null}

            <h1
              id="page-title"
              tabIndex={-1}
              className={`${eyebrow ? "mt-1 " : ""}text-2xl font-semibold tracking-tight text-ink sm:text-3xl`}
            >
              {title}
            </h1>

            {description ? (
              <p className="mt-2 max-w-3xl text-sm leading-6 text-ink-soft">{description}</p>
            ) : null}
          </div>
        </div>

        {actions ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">{actions}</div>
        ) : null}
      </div>

      {filters ? (
        <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-hairline pt-4">
          {filters}
        </div>
      ) : null}

      {meta ? (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-ink-soft">
          {meta}
        </p>
      ) : null}
    </header>
  );
}
