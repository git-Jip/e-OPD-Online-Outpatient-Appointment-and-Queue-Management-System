import { LineIcon } from "../navigation/LineIcon.jsx";

/* Presentation pieces shared by the secretary, staff and patient profile pages and the personnel
   profile shell. They follow the identity band and "Your details" groups in docs/proposed-project.md. */

function initialsOf(name) {
  return name.split(" ").filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase() || "•";
}

function LockedBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-canvas-muted px-2 py-0.5 text-xs font-semibold text-ink-soft">
      <LineIcon name="lock" className="h-3 w-3" />
      Locked
    </span>
  );
}

/* Identity band for profiles without a picture editor: initials, role and name. */
export function ProfileIdentityBand({ name, roleLabel }) {
  return (
    <div className="rounded-t-2xl border-b border-brand-100 bg-brand-50 px-5 py-6 sm:px-8 sm:py-8">
      <div className="flex items-center gap-5">
        <span aria-hidden="true" className="grid h-20 w-20 shrink-0 place-items-center rounded-full bg-brand-100 text-2xl font-semibold text-brand-800">
          {initialsOf(name)}
        </span>
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-brand-700">{roleLabel}</p>
          <h2 className="mt-1.5 break-words text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{name}</h2>
        </div>
      </div>
    </div>
  );
}

export function ProfileField({ label, value, locked = false, wide = false, children }) {
  return (
    <div className={wide ? "min-w-0 sm:col-span-2" : "min-w-0"}>
      <dt className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-ink-soft">
        <span>{label}</span>
        {locked ? <LockedBadge /> : null}
      </dt>
      <dd className="mt-1 whitespace-pre-wrap break-words text-sm font-semibold text-ink">
        {children ?? (value || <span className="font-medium text-ink-soft">Not provided</span>)}
      </dd>
    </div>
  );
}

export function ProfileDetailSection({ id, icon, title, children }) {
  return (
    <div role="group" aria-labelledby={id} className="min-w-0 border-t border-canvas-muted pt-6 first:border-t-0 first:pt-0">
      <h3 id={id} className="flex items-center gap-2.5 text-sm font-semibold text-ink">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
          <LineIcon name={icon} className="h-4 w-4" />
        </span>
        {title}
      </h3>
      <dl className="mt-4 grid gap-x-6 gap-y-5 text-sm sm:grid-cols-2">{children}</dl>
    </div>
  );
}

export function ProfileFormSection({ icon, title, children }) {
  return (
    <fieldset className="min-w-0 border-t border-canvas-muted pt-7 first:border-t-0 first:pt-0">
      <legend className="mb-4 w-full">
        <span className="flex items-center gap-2.5 text-sm font-semibold text-ink">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
            <LineIcon name={icon} className="h-4 w-4" />
          </span>
          {title}
        </span>
      </legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}
