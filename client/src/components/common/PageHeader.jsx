/* Compact page header for workspace pages.
 *
 * Replaces the large navy hero on sub-pages: it carries the page title plus the
 * page's own controls in fixed slots, so filters stop appearing in a different
 * place on every page. The full hero is reserved for role dashboards, where the
 * arrival moment earns the space.
 *
 * This renders the page's <h1>. DashboardLayout deliberately shows the page
 * title as a <p>, because every page under it owns its own heading -- so the
 * page must delete its old <h1> when it adopts this.
 *
 * Styled with inline utilities rather than a styles.css class on purpose:
 * rules inside @layer components lose to Tailwind utilities, so a component
 * class here could be silently overridden by any caller.
 */
export function PageHeader({ title, description, eyebrow, actions, filters, meta }) {
  return (
    <header className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-950/5 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          {eyebrow ? (
            <p className="text-xs font-black uppercase tracking-[0.18em] text-brand-700">
              {eyebrow}
            </p>
          ) : null}

          {/* id + tabIndex cost nothing now and make a skip-link or
              focus-on-route-change a one-liner later. */}
          <h1
            id="page-title"
            tabIndex={-1}
            className="text-2xl font-black tracking-tight text-ink sm:text-3xl"
          >
            {title}
          </h1>

          {description ? (
            <p className="mt-1.5 max-w-3xl text-sm leading-6 text-slate-600">{description}</p>
          ) : null}
        </div>

        {actions ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
        ) : null}
      </div>

      {filters ? (
        <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-slate-200 pt-4">
          {filters}
        </div>
      ) : null}

      {meta ? (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-slate-500">
          {meta}
        </p>
      ) : null}
    </header>
  );
}
